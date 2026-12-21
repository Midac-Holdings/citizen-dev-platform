import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addComment, addDesign, baseName, clearCache, currentMonth, formatTime, loadGallery, LOCAL_KEY, MAX_HTML_BYTES, monthsBetween, titleOf, validateHtmlFile } from './store';

describe('日付', () => {
  it('日本時間の月', () => {
    expect(currentMonth(Date.parse('2026-12-31T15:00:00Z'))).toBe('2027-01');
  });
  it('月の並び（新しい順）', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual(['2027-02', '2027-01', '2026-12', '2026-11']);
    expect(monthsBetween('2026-12', '2026-12')).toEqual(['2026-12']);
  });
  it('表示用の日時', () => {
    expect(formatTime('2026-12-21T00:30:00Z')).toBe('2026/12/21 09:30');
    expect(formatTime('x')).toBe('');
  });
});

describe('HTML の確認', () => {
  it('タイトルとファイル名', () => {
    expect(titleOf('<title> A案 </title><p>x</p>')).toBe('A案');
    expect(titleOf('<p>x</p>')).toBe('');
    expect(baseName('top.html')).toBe('top');
  });
  it('形式・中身・大きさ', () => {
    expect(validateHtmlFile('a.html', '<p>x</p>')).toBeNull();
    expect(validateHtmlFile('a.HTM', '<p>x</p>')).toBeNull();
    expect(validateHtmlFile('a.txt', '<p>x</p>')).toMatch(/HTML ファイル/);
    expect(validateHtmlFile('a.html', '  ')).toMatch(/空/);
    expect(validateHtmlFile('a.html', 'x'.repeat(MAX_HTML_BYTES + 1))).toMatch(/大きすぎ/);
  });
});

describe('社内の保存先への保存', () => {
  beforeEach(() => clearCache());
  afterEach(() => vi.unstubAllGlobals());

  it('デザイン案を JSON（種類 designs）で保存する', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ file: { id: `designs/2026/12/21/x_${body.file.name}`, kind: body.kind, name: body.file.name, size: 1, uploadedAt: '2026-12-21T00:00:00Z', uploadedBy: 'taro@example.com' } }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const d = await addDesign('remote', { title: ' 日本語の案 ', note: '', fileName: 'a.html', html: '<p>こんにちは</p>' });
    expect(d).toMatchObject({ id: 'designs/2026/12/21/x_design.json', title: '日本語の案', uploadedBy: 'taro@example.com' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/files/cp-hpdesigngallery');
    const sent = JSON.parse(String(init!.body));
    expect(sent.kind).toBe('designs');
    const bytes = Uint8Array.from(atob(sent.file.data), (c) => c.charCodeAt(0));
    expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual({ type: 'design', title: '日本語の案', note: '', fileName: 'a.html', html: '<p>こんにちは</p>' });
  });

  it('コメントを JSON（種類 comments）で保存する', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ file: { id: 'comments/2026/12/21/y_comment.json', kind: 'comments', name: 'comment.json', size: 1, uploadedAt: '2026-12-21T00:00:00Z', uploadedBy: 'h@example.com' } })));
    vi.stubGlobal('fetch', fetchMock);
    const c = await addComment('remote', 'designs/1', ' よい ');
    expect(c).toMatchObject({ designId: 'designs/1', text: 'よい', uploadedBy: 'h@example.com' });
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)).kind).toBe('comments');
  });

  it('保存に失敗したら API のメッセージを伝える', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'ファイルは 8MB までです' }), { status: 400 })));
    await expect(addComment('remote', 'd', 'x')).rejects.toThrow('ファイルは 8MB までです');
  });

  it('壊れたファイルは一覧から除く', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/download')) return new Response('not json');
        const kind = new URL(url, 'http://localhost').searchParams.get('kind');
        return new Response(JSON.stringify({ files: kind === 'designs' ? [{ id: 'designs/2026/12/21/a', kind, name: 'a', size: 1, uploadedAt: '', uploadedBy: '' }] : [] }));
      }),
    );
    const g = await loadGallery(Date.parse('2026-12-21T00:00:00Z'));
    expect(g).toEqual({ mode: 'remote', designs: [], comments: [] });
  });
});

describe('ブラウザ内への保存（テスト用の画面）', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCache();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('保存先がなければブラウザ内に保存する', async () => {
    const g = await loadGallery();
    expect(g.mode).toBe('local');
    await addDesign('local', { title: 'A', note: '', fileName: 'a.html', html: '<p>a</p>' }, Date.parse('2026-12-21T00:00:00Z'));
    await addDesign('local', { title: 'B', note: '', fileName: 'b.html', html: '<p>b</p>' }, Date.parse('2026-12-22T00:00:00Z'));
    const again = await loadGallery();
    expect(again.designs.map((d) => d.title)).toEqual(['B', 'A']);
  });

  it('壊れたデータは空として扱う', async () => {
    localStorage.setItem(LOCAL_KEY, '{bad');
    expect((await loadGallery()).designs).toEqual([]);
  });
});
