// Azure Blob Storage とのやり取り（アプリがアップしたファイルの保存先）。
// - 外部ライブラリは使わない（Node.js の fetch で Blob の REST API を呼ぶ）
// - 鍵は使わない。App Service のマネージド ID でトークンを取る（ストレージ側でキーのアクセスは無効）
// - ストレージ アカウントの URL は環境変数 DATA_BLOB_URL（例：https://midaccitizenprod.blob.core.windows.net）
// - コンテナ名はアプリの id（<部署コード>-<アプリ名>）。アプリごとに 1 つ
import { createHash } from 'node:crypto';

const API_VERSION = '2023-11-03';
const STORAGE_RESOURCE = 'https://storage.azure.com/';
// コンテナ名の決まり：英小文字・数字・ハイフン、3〜63 文字、ハイフンは連続しない・先頭と末尾に置かない
export const CONTAINER = /^(?=.{3,63}$)[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * App Service のマネージド ID でトークンを取る（期限の 5 分前まで使い回す）。
 * App Service は IDENTITY_ENDPOINT と IDENTITY_HEADER を自動で設定する。
 */
export function createManagedIdentityToken({ env = process.env, fetchFn = fetch, now = () => Date.now() } = {}) {
  let cached = null;
  return async function getToken() {
    if (cached && cached.expiresAt - 5 * 60 * 1000 > now()) return cached.token;
    if (!env.IDENTITY_ENDPOINT || !env.IDENTITY_HEADER) {
      throw Object.assign(new Error('マネージド ID が有効ではありません（App Service の「ID」でシステム割り当てをオンにしてください）'), { status: 503 });
    }
    const url = `${env.IDENTITY_ENDPOINT}?resource=${encodeURIComponent(STORAGE_RESOURCE)}&api-version=2019-08-01`;
    const res = await fetchFn(url, { headers: { 'X-IDENTITY-HEADER': env.IDENTITY_HEADER } });
    if (!res.ok) throw Object.assign(new Error(`マネージド ID のトークンを取得できません（${res.status}）`), { status: 503 });
    const body = await res.json();
    cached = { token: body.access_token, expiresAt: Number(body.expires_on) * 1000 || now() + 10 * 60 * 1000 };
    return cached.token;
  };
}

/** Blob の名前（フォルダ区切りの / は残す）を URL 用にする */
const encodeName = (name) => name.split('/').map(encodeURIComponent).join('/');

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (XML_ENTITIES[e] ?? m),
  );
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? unxml(m[1]) : '';
};

/** 一覧（List Blobs）の XML を読む */
export function parseBlobList(xml) {
  const items = [];
  for (const [, blob] of xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)) {
    const meta = {};
    const metaXml = blob.match(/<Metadata>([\s\S]*?)<\/Metadata>/)?.[1] ?? '';
    for (const [, k, v] of metaXml.matchAll(/<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g)) meta[k.toLowerCase()] = unxml(v);
    items.push({
      name: tag(blob, 'Name'),
      size: Number(tag(blob, 'Content-Length')) || 0,
      contentType: tag(blob, 'Content-Type'),
      lastModified: tag(blob, 'Last-Modified'),
      metadata: meta,
    });
  }
  return { items, nextMarker: tag(xml, 'NextMarker') };
}

/**
 * Blob Storage を使う保存先。
 * - ensureContainer(container)：なければ作る
 * - put(container, name, bytes, { contentType, metadata })：同じ名前があれば上書きせず 409
 * - list(container, prefix, max)：名前が prefix で始まるものを、メタデータ付きで
 * - get(container, name)：中身とメタデータ。なければ null
 */
export function createBlobStore({ url, getToken, fetchFn = fetch }) {
  const base = String(url).replace(/\/+$/, '');
  async function call(method, path, { headers = {}, body, ok = [200, 201] } = {}) {
    const res = await fetchFn(`${base}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${await getToken()}`, 'x-ms-version': API_VERSION, 'x-ms-date': new Date().toUTCString(), ...headers },
      body,
    });
    if (!ok.includes(res.status)) {
      const text = await res.text().catch(() => '');
      const code = tag(text, 'Code') || res.headers.get?.('x-ms-error-code') || '';
      throw Object.assign(new Error(`Blob Storage エラー ${res.status} ${code}`.trim()), { status: res.status, code });
    }
    return res;
  }
  const checkContainer = (c) => {
    if (!CONTAINER.test(c)) throw Object.assign(new Error(`コンテナ名「${String(c).slice(0, 70)}」は使えません`), { status: 400 });
  };
  return {
    kind: 'blob',
    async ensureContainer(container) {
      checkContainer(container);
      const res = await call('PUT', `${container}?restype=container`, { ok: [201, 409] });
      return res.status === 201;
    },
    async put(container, name, bytes, { contentType = 'application/octet-stream', metadata = {} } = {}) {
      checkContainer(container);
      const meta = Object.fromEntries(Object.entries(metadata).map(([k, v]) => [`x-ms-meta-${k}`, String(v)]));
      await call('PUT', `${container}/${encodeName(name)}`, {
        headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': contentType, 'If-None-Match': '*', ...meta },
        body: bytes,
      });
    },
    async list(container, prefix, max = 500) {
      checkContainer(container);
      const items = [];
      let marker = '';
      do {
        const q = `restype=container&comp=list&include=metadata&maxresults=${Math.min(max, 5000)}&prefix=${encodeURIComponent(prefix)}${marker ? `&marker=${encodeURIComponent(marker)}` : ''}`;
        const res = await call('GET', `${container}?${q}`, { ok: [200, 404] });
        if (res.status === 404) return [];
        const page = parseBlobList(await res.text());
        items.push(...page.items);
        marker = page.nextMarker;
      } while (marker && items.length < max);
      return items.slice(0, max);
    },
    async get(container, name) {
      checkContainer(container);
      const res = await call('GET', `${container}/${encodeName(name)}`, { ok: [200, 404] });
      if (res.status === 404) return null;
      const metadata = {};
      res.headers.forEach?.((v, k) => {
        if (k.toLowerCase().startsWith('x-ms-meta-')) metadata[k.slice(10).toLowerCase()] = v;
      });
      return { bytes: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') ?? 'application/octet-stream', metadata };
    },
  };
}

/** テスト・ローカル用：メモリに置く保存先（Blob Storage と同じ使い方） */
export function createMemoryStore() {
  const containers = new Map();
  return {
    kind: 'memory',
    containers,
    async ensureContainer(container) {
      if (containers.has(container)) return false;
      containers.set(container, new Map());
      return true;
    },
    async put(container, name, bytes, { contentType = 'application/octet-stream', metadata = {} } = {}) {
      const c = containers.get(container);
      if (!c) throw Object.assign(new Error('Blob Storage エラー 404 ContainerNotFound'), { status: 404 });
      if (c.has(name)) throw Object.assign(new Error('Blob Storage エラー 409 BlobAlreadyExists'), { status: 409 });
      c.set(name, { bytes: Buffer.from(bytes), contentType, metadata: { ...metadata }, lastModified: new Date().toUTCString() });
    },
    async list(container, prefix, max = 500) {
      const c = containers.get(container);
      if (!c) return [];
      return [...c.entries()]
        .filter(([n]) => n.startsWith(prefix))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(0, max)
        .map(([name, v]) => ({ name, size: v.bytes.length, contentType: v.contentType, lastModified: v.lastModified, metadata: { ...v.metadata } }));
    },
    async get(container, name) {
      const v = containers.get(container)?.get(name);
      return v ? { bytes: v.bytes, contentType: v.contentType, metadata: { ...v.metadata } } : null;
    },
  };
}

/** 環境変数から保存先を作る。DATA_BLOB_URL がなければ null（保存しない） */
export function storeFromEnv(env = process.env, fetchFn = fetch) {
  const url = String(env.DATA_BLOB_URL ?? '').trim();
  if (!url) return null;
  if (!/^https:\/\/[a-z0-9]{3,24}\.blob\.core\.windows\.net\/?$/.test(url)) {
    throw new Error(`DATA_BLOB_URL「${url.slice(0, 80)}」は https://<アカウント名>.blob.core.windows.net の形で設定してください`);
  }
  return createBlobStore({ url, getToken: createManagedIdentityToken({ env, fetchFn }), fetchFn });
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
