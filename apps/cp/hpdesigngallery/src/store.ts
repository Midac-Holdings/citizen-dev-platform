// デザイン案とコメントの保存・読み込み。
// - 本番・検証用：基盤のファイル保存 API（/api/files/cp-hpdesigngallery）で、社内の保存先（Azure）に JSON として残す。
//   デザイン案は種類 designs、コメントは種類 comments、いいねは種類 likes。保存先では「種類/年/月/日」のフォルダに、
//   アップした人と日時つきで記録される。上書き・削除はできない（消すのは AI担当）。
// - テスト用の画面（プレビュー1）：API が not-configured を返すので、このブラウザの中（localStorage）にだけ保存する。
const API = '/api/files/cp-hpdesigngallery';
export const LOCAL_KEY = 'cp-hpdesigngallery:data';
/** 保存を始めた月。一覧はこの月から今月までを集める */
export const START_MONTH = '2026-12';
/** 1つのデザイン案の HTML の上限（保存先の上限 8MB に、JSON にしたときの増え分の余裕を見る） */
export const MAX_HTML_BYTES = 4 * 1024 * 1024;

export type Design = {
  id: string;
  title: string;
  note: string;
  fileName: string;
  html: string;
  uploadedAt: string;
  uploadedBy: string;
};

export type Comment = {
  id: string;
  designId: string;
  text: string;
  uploadedAt: string;
  uploadedBy: string;
};

/** いいねの記録。押す・取り消すたびに1件ずつ残し、人ごとの最後の記録で数える（保存先は上書きできないため） */
export type Like = {
  id: string;
  designId: string;
  on: boolean;
  uploadedAt: string;
  uploadedBy: string;
};

export type Mode = 'remote' | 'local';

export type Gallery = { mode: Mode; designs: Design[]; comments: Comment[]; likes: Like[] };

type StoredFile = { id: string; kind: string; name: string; size: number; uploadedAt: string; uploadedBy: string };

type DesignFile = { type: 'design'; title: string; note: string; fileName: string; html: string };
type CommentFile = { type: 'comment'; designId: string; text: string };
type LikeFile = { type: 'like'; designId: string; on: boolean };

export class StoreError extends Error {}

class NotConfigured extends Error {}

// ---- 日付 ----

/** 日本時間の「YYYY-MM」 */
export function currentMonth(now = Date.now()): string {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 7);
}

/** from から to までの「YYYY-MM」（新しい順）。to が from より前なら to だけ */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = to.split('-').map(Number);
  while (out.length < 120) {
    const s = `${y}-${String(m).padStart(2, '0')}`;
    out.push(s);
    if (s <= from) break;
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

/** 日本時間の「2026/12/21 08:30」 */
export function formatTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t + 9 * 3600 * 1000).toISOString();
  return `${d.slice(0, 4)}/${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`;
}

const newestFirst = <T extends { uploadedAt: string }>(a: T, b: T) => (a.uploadedAt < b.uploadedAt ? 1 : a.uploadedAt > b.uploadedAt ? -1 : 0);
const oldestFirst = <T extends { uploadedAt: string }>(a: T, b: T) => -newestFirst(a, b);

// ---- HTML の取り扱い ----

/** HTML の <title> を取り出す（なければ空） */
export function titleOf(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.title ?? '').trim().slice(0, 100);
  } catch {
    return '';
  }
}

/** ファイル名から拡張子を除いたもの */
export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || fileName;
}

export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** アップする HTML の確認。問題があればメッセージ */
export function validateHtmlFile(name: string, html: string): string | null {
  if (!/\.html?$/i.test(name)) return 'HTML ファイル（.html / .htm）を選んでください';
  if (!html.trim()) return 'ファイルの中身が空です';
  if (byteLength(html) > MAX_HTML_BYTES) return `ファイルが大きすぎます（${MAX_HTML_BYTES / 1024 / 1024}MB まで）`;
  return null;
}

// ---- 社内の保存先（API） ----

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function failure(res: Response): Promise<Error> {
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  // 静的 Web アプリ（テスト用）で保存先がない・API がないときは、ブラウザ内に保存する
  if (data?.code === 'not-configured' || res.status === 404) return new NotConfigured();
  return new StoreError(data?.error ?? `保存先との通信に失敗しました（${res.status}）`);
}

async function apiList(kind: string, month: string): Promise<StoredFile[]> {
  const res = await fetch(`${API}?month=${encodeURIComponent(month)}&kind=${encodeURIComponent(kind)}`);
  if (!res.ok) throw await failure(res);
  return ((await res.json()).files ?? []) as StoredFile[];
}

async function apiRead<T>(id: string): Promise<T | null> {
  const res = await fetch(`${API}/download?id=${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  try {
    return JSON.parse(await res.text()) as T;
  } catch {
    return null;
  }
}

async function apiSave(kind: string, name: string, content: object): Promise<StoredFile> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, file: { name, data: toBase64(JSON.stringify(content)) } }),
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()).file as StoredFile;
}

// 保存したファイルは書き換わらないので、一度読んだ中身は使い回す
const cache = new Map<string, unknown>();
export function clearCache() {
  cache.clear();
}

async function readCached<T>(id: string): Promise<T | null> {
  if (cache.has(id)) return cache.get(id) as T;
  const v = await apiRead<T>(id);
  if (v) cache.set(id, v);
  return v;
}

async function loadRemote(now: number): Promise<Gallery> {
  const months = monthsBetween(START_MONTH, currentMonth(now));
  const kinds = ['designs', 'comments', 'likes'];
  const lists = await Promise.all(months.flatMap((m) => kinds.map((k) => apiList(k, m))));
  const designFiles = lists.filter((_, i) => i % 3 === 0).flat();
  const commentFiles = lists.filter((_, i) => i % 3 === 1).flat();
  const likeFiles = lists.filter((_, i) => i % 3 === 2).flat();

  const designs = (
    await Promise.all(
      designFiles.map(async (f): Promise<Design | null> => {
        const c = await readCached<DesignFile>(f.id);
        if (!c || c.type !== 'design' || typeof c.html !== 'string') return null;
        return { id: f.id, title: String(c.title ?? ''), note: String(c.note ?? ''), fileName: String(c.fileName ?? ''), html: c.html, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
      }),
    )
  ).filter((d): d is Design => d !== null);

  const comments = (
    await Promise.all(
      commentFiles.map(async (f): Promise<Comment | null> => {
        const c = await readCached<CommentFile>(f.id);
        if (!c || c.type !== 'comment' || typeof c.text !== 'string') return null;
        return { id: f.id, designId: String(c.designId ?? ''), text: c.text, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
      }),
    )
  ).filter((c): c is Comment => c !== null);

  const likes = (
    await Promise.all(
      likeFiles.map(async (f): Promise<Like | null> => {
        const c = await readCached<LikeFile>(f.id);
        if (!c || c.type !== 'like' || typeof c.on !== 'boolean') return null;
        return { id: f.id, designId: String(c.designId ?? ''), on: c.on, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
      }),
    )
  ).filter((l): l is Like => l !== null);

  return { mode: 'remote', designs: designs.sort(newestFirst), comments: comments.sort(oldestFirst), likes: likes.sort(oldestFirst) };
}

// ---- このブラウザの中（テスト用の画面） ----

type LocalData = { designs: Design[]; comments: Comment[]; likes: Like[] };

export function loadLocal(): LocalData {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}');
    return {
      designs: Array.isArray(raw.designs) ? raw.designs : [],
      comments: Array.isArray(raw.comments) ? raw.comments : [],
      likes: Array.isArray(raw.likes) ? raw.likes : [],
    };
  } catch {
    return { designs: [], comments: [], likes: [] };
  }
}

function saveLocal(data: LocalData) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
  } catch {
    throw new StoreError('ブラウザの保存できる量を超えました。小さいファイルでお試しください');
  }
}

const localId = (prefix: string, now: number) => `${prefix}-${now}-${Math.random().toString(36).slice(2, 8)}`;

// ---- 自分（このブラウザで使っている人） ----
// 保存したときに保存先が返す「アップした人」を覚えておき、自分のいいねかどうかの判断に使う。
// （ログインの仕組みには触れない。まだ何も保存していないときは「いいねしていない」として扱う）
export const ME_KEY = 'cp-hpdesigngallery:me';
export const LOCAL_ME = 'あなた';

function rememberMe(who: string) {
  try {
    if (who) localStorage.setItem(ME_KEY, who);
  } catch {
    // 覚えられなくても動く
  }
}

export function myName(mode: Mode): string | null {
  if (mode === 'local') return LOCAL_ME;
  try {
    return localStorage.getItem(ME_KEY);
  } catch {
    return null;
  }
}

// ---- いいねの集計 ----

export type LikeSummary = { count: number; users: string[]; mine: boolean };

/** デザイン案ごとのいいね。人ごとに最後の記録だけを見る（押す→取り消す→押す、でも1人1つ） */
export function summarizeLikes(likes: Like[], me: string | null): Map<string, LikeSummary> {
  const last = new Map<string, Like>();
  for (const l of [...likes].sort(oldestFirst)) last.set(`${l.designId}\n${l.uploadedBy}`, l);
  const out = new Map<string, LikeSummary>();
  for (const l of last.values()) {
    if (!l.on) continue;
    const s = out.get(l.designId) ?? { count: 0, users: [], mine: false };
    s.count += 1;
    s.users.push(l.uploadedBy);
    if (me && l.uploadedBy === me) s.mine = true;
    out.set(l.designId, s);
  }
  return out;
}

export const NO_LIKES: LikeSummary = { count: 0, users: [], mine: false };

// ---- 画面から使う関数 ----

/** デザイン案とコメントを全部読み込む。保存先がない環境では、ブラウザ内のものを返す */
export async function loadGallery(now = Date.now()): Promise<Gallery> {
  try {
    return await loadRemote(now);
  } catch (e) {
    if (e instanceof NotConfigured) {
      const d = loadLocal();
      return { mode: 'local', designs: [...d.designs].sort(newestFirst), comments: [...d.comments].sort(oldestFirst), likes: [...d.likes].sort(oldestFirst) };
    }
    if (e instanceof StoreError) throw e;
    throw new StoreError('保存先に接続できませんでした。時間をおいて「最新にする」を押してください');
  }
}

export async function addDesign(mode: Mode, input: { title: string; note: string; fileName: string; html: string }, now = Date.now()): Promise<Design> {
  const content: DesignFile = { type: 'design', title: input.title.trim(), note: input.note.trim(), fileName: input.fileName, html: input.html };
  if (mode === 'local') {
    const design: Design = { id: localId('design', now), ...content, uploadedAt: new Date(now).toISOString(), uploadedBy: 'あなた' };
    const d = loadLocal();
    saveLocal({ ...d, designs: [...d.designs, design] });
    return design;
  }
  try {
    const f = await apiSave('designs', 'design.json', content);
    cache.set(f.id, content);
    rememberMe(f.uploadedBy);
    return { id: f.id, title: content.title, note: content.note, fileName: content.fileName, html: content.html, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
  } catch (e) {
    throw e instanceof StoreError ? e : new StoreError('保存できませんでした。時間をおいてお試しください');
  }
}

export async function addComment(mode: Mode, designId: string, text: string, now = Date.now()): Promise<Comment> {
  const content: CommentFile = { type: 'comment', designId, text: text.trim() };
  if (mode === 'local') {
    const comment: Comment = { id: localId('comment', now), designId, text: content.text, uploadedAt: new Date(now).toISOString(), uploadedBy: 'あなた' };
    const d = loadLocal();
    saveLocal({ ...d, comments: [...d.comments, comment] });
    return comment;
  }
  try {
    const f = await apiSave('comments', 'comment.json', content);
    cache.set(f.id, content);
    rememberMe(f.uploadedBy);
    return { id: f.id, designId, text: content.text, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
  } catch (e) {
    throw e instanceof StoreError ? e : new StoreError('保存できませんでした。時間をおいてお試しください');
  }
}

/** いいねする（on: true）／取り消す（on: false） */
export async function setLike(mode: Mode, designId: string, on: boolean, now = Date.now()): Promise<Like> {
  const content: LikeFile = { type: 'like', designId, on };
  if (mode === 'local') {
    const like: Like = { id: localId('like', now), designId, on, uploadedAt: new Date(now).toISOString(), uploadedBy: LOCAL_ME };
    const d = loadLocal();
    saveLocal({ ...d, likes: [...d.likes, like] });
    return like;
  }
  try {
    const f = await apiSave('likes', 'like.json', content);
    cache.set(f.id, content);
    rememberMe(f.uploadedBy);
    return { id: f.id, designId, on, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
  } catch (e) {
    throw e instanceof StoreError ? e : new StoreError('いいねを保存できませんでした。時間をおいてお試しください');
  }
}
