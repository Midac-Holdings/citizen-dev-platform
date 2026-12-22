import { describe, expect, it, vi } from 'vitest';
import { createBlobStore, createManagedIdentityToken, createMemoryStore, parseBlobList, storeFromEnv } from './blobStore.js';

const LIST_XML = `<?xml version="1.0" encoding="utf-8"?>
<EnumerationResults ServiceEndpoint="https://x.blob.core.windows.net/" ContainerName="ac-ca">
  <Prefix>receivables/</Prefix>
  <Blobs>
    <Blob>
      <Name>receivables/2026/12/11/093000_abc123_債権&amp;一覧.csv</Name>
      <Properties><Last-Modified>Fri, 11 Dec 2026 00:30:00 GMT</Last-Modified><Content-Length>1234</Content-Length><Content-Type>text/csv</Content-Type></Properties>
      <Metadata><kind>receivables</kind><originalname>%E5%82%B5%E6%A8%A9.csv</originalname><uploadedby>taro%40midac.example</uploadedby></Metadata>
    </Blob>
  </Blobs>
  <NextMarker>page2</NextMarker>
</EnumerationResults>`;

const response = (status, body = '', headers = {}) => new Response(body, { status, headers });

describe('マネージド ID のトークン', () => {
  it('App Service の IDENTITY_ENDPOINT から取り、期限が近づくまで使い回す', async () => {
    const fetchFn = vi.fn(async () => response(200, JSON.stringify({ access_token: 'tok', expires_on: '2000000000' })));
    const getToken = createManagedIdentityToken({ env: { IDENTITY_ENDPOINT: 'http://169.254.0.1/msi/token', IDENTITY_HEADER: 'h' }, fetchFn, now: () => 1_000_000_000_000 });
    expect(await getToken()).toBe('tok');
    expect(await getToken()).toBe('tok');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toContain('resource=https%3A%2F%2Fstorage.azure.com%2F');
    expect(init.headers['X-IDENTITY-HEADER']).toBe('h');
  });

  it('マネージド ID が無効なら 503', async () => {
    const getToken = createManagedIdentityToken({ env: {}, fetchFn: vi.fn() });
    await expect(getToken()).rejects.toMatchObject({ status: 503 });
  });
});

describe('Blob Storage（REST）', () => {
  const setup = (handler) => {
    const fetchFn = vi.fn(handler);
    return { fetchFn, store: createBlobStore({ url: 'https://acct.blob.core.windows.net/', getToken: async () => 'tok', fetchFn }) };
  };

  it('コンテナを作る（あれば 409 で、作らない）', async () => {
    const { fetchFn, store } = setup(async () => response(201));
    expect(await store.ensureContainer('ac-ca')).toBe(true);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://acct.blob.core.windows.net/ac-ca?restype=container');
    expect(init.method).toBe('PUT');
    expect(init.headers.Authorization).toBe('Bearer tok');
    const exists = setup(async () => response(409, '<Error><Code>ContainerAlreadyExists</Code></Error>'));
    expect(await exists.store.ensureContainer('ac-ca')).toBe(false);
    await expect(store.ensureContainer('Bad_Name')).rejects.toMatchObject({ status: 400 });
  });

  it('ファイルを置く：日本語の名前は URL に変換し、上書きはしない（If-None-Match）', async () => {
    const { fetchFn, store } = setup(async () => response(201));
    await store.put('ac-ca', 'receivables/2026/12/11/093000_abc_債権.csv', Buffer.from('a,b'), { contentType: 'text/csv', metadata: { kind: 'receivables' } });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(`https://acct.blob.core.windows.net/ac-ca/receivables/2026/12/11/093000_abc_${encodeURIComponent('債権.csv')}`);
    expect(init.headers['x-ms-blob-type']).toBe('BlockBlob');
    expect(init.headers['If-None-Match']).toBe('*');
    expect(init.headers['x-ms-meta-kind']).toBe('receivables');
  });

  it('失敗はエラーコード付きで知らせる', async () => {
    const { store } = setup(async () => response(403, '<Error><Code>AuthorizationPermissionMismatch</Code></Error>'));
    await expect(store.put('ac-ca', 'a/b.csv', Buffer.from('x'))).rejects.toMatchObject({ status: 403, code: 'AuthorizationPermissionMismatch' });
  });

  it('一覧の XML を読む（文字の置き換え・メタデータ・次のページ）', () => {
    const { items, nextMarker } = parseBlobList(LIST_XML);
    expect(nextMarker).toBe('page2');
    expect(items).toEqual([
      {
        name: 'receivables/2026/12/11/093000_abc123_債権&一覧.csv',
        size: 1234,
        contentType: 'text/csv',
        lastModified: 'Fri, 11 Dec 2026 00:30:00 GMT',
        metadata: { kind: 'receivables', originalname: '%E5%82%B5%E6%A8%A9.csv', uploadedby: 'taro%40midac.example' },
      },
    ]);
  });

  it('一覧は次のページまでたどる', async () => {
    const pages = [LIST_XML, LIST_XML.replace('<NextMarker>page2</NextMarker>', '<NextMarker />')];
    const { fetchFn, store } = setup(async () => response(200, pages.shift()));
    const items = await store.list('ac-ca', 'receivables/');
    expect(items).toHaveLength(2);
    expect(fetchFn.mock.calls[1][0]).toContain('marker=page2');
  });

  it('ファイルを取り出す（メタデータ付き。なければ null）', async () => {
    const { store } = setup(async () => response(200, 'a,b', { 'content-type': 'text/csv', 'x-ms-meta-kind': 'payments' }));
    const got = await store.get('ac-ca', 'payments/2026/12/11/x.csv');
    expect(got.bytes.toString()).toBe('a,b');
    expect(got.metadata).toEqual({ kind: 'payments' });
    const none = setup(async () => response(404));
    expect(await none.store.get('ac-ca', 'x/y.csv')).toBeNull();
  });
});

describe('保存先の設定', () => {
  it('DATA_BLOB_URL がなければ保存しない（null）。形が違えば知らせる', () => {
    expect(storeFromEnv({})).toBeNull();
    expect(storeFromEnv({ DATA_BLOB_URL: 'https://midaccitizenprod.blob.core.windows.net' }).kind).toBe('blob');
    expect(() => storeFromEnv({ DATA_BLOB_URL: 'https://example.com/' })).toThrow(/DATA_BLOB_URL/);
  });

  it('メモリの保存先も同じ使い方（上書きしない）', async () => {
    const s = createMemoryStore();
    await s.ensureContainer('ac-ca');
    await s.put('ac-ca', 'a/1.csv', Buffer.from('x'));
    await expect(s.put('ac-ca', 'a/1.csv', Buffer.from('y'))).rejects.toMatchObject({ status: 409 });
    expect((await s.list('ac-ca', 'a/')).map((i) => i.name)).toEqual(['a/1.csv']);
  });
});
