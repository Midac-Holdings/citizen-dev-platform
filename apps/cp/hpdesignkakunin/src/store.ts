// デザイン案（HTML）とコメントの保存。
// - 本番・検証の画面：基盤のファイル保存 API（/api/files/cp-hpdesignkakunin）で社内の保存先（Azure）に残し、全員で共有する
//     デザイン案 … 種類「designs」に HTML ファイルとして保存
//     コメント   … 種類「c-<案の番号>」に、1件ずつ小さな JSON ファイルとして保存（上書き・削除はしない）
// - テスト用の画面（プレビュー1）：API が保存しない（not-configured）ので、このブラウザ内（localStorage）に保存する
const API = '/api/files/cp-hpdesignkakunin';
const LOCAL_KEY = 'cp-hpdesignkakunin:v1';
/** さかのぼって表示する月数 */
export const MONTHS = 12;

export type Mode = 'shared' | 'local';
export type Design = { id: string; name: string; uploadedAt: string; uploadedBy: string };
export type Comment = { id: string; text: string; place: string; uploadedAt: string; uploadedBy: string };

type StoredFile = { id: string; kind: string; name: string; size: number; uploadedAt: string; uploadedBy: string };
type LocalData = { designs: (Design & { html: string })[]; comments: Record<string, Comment[]> };

export class NotConfigured extends Error {}

// ---------- 小さな道具 ----------

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const textToBase64 = (text: string) => toBase64(new TextEncoder().encode(text));

/** 日本時間の「YYYY-MM」を、今月から n か月分（新しい順） */
export function recentMonths(now = Date.now(), n = MONTHS): string[] {
  const d = new Date(now + 9 * 3600 * 1000);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + 1;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

/** 案の保存場所の名前（例：designs/2026/12/16/093000_a1b2c3_案A.html）から、コメントの種類名を作る */
export function commentKind(designId: string): string {
  const m = /^designs\/(\d{4})\/(\d{2})\/(\d{2})\/(\d{6})_([0-9a-f]{6})_/.exec(designId);
  if (m) return `c-${m[1]}${m[2]}${m[3]}${m[4]}-${m[5]}`;
  // ブラウザ内の保存（local- で始まる番号）
  return `c-${designId.replace(/[^a-z0-9]/g, '').slice(0, 29)}`;
}

/** 案の名前を、保存するファイル名にする（「.html」を付ける） */
export function designFileName(name: string): string {
  const base = name.trim().replace(/\.html?$/i, '').replace(/[\u0000-\u001f\u007f/\\:*?"<>|#%]/g, '_').slice(0, 80);
  return `${base || 'デザイン案'}.html`;
}
const designNameOf = (fileName: string) => fileName.replace(/\.html?$/i, '');

/** 日本時間の「12/16 09:30」 */
export function formatTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t + 9 * 3600 * 1000).toISOString();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`;
}

const newest = <T extends { uploadedAt: string }>(a: T, b: T) => (a.uploadedAt < b.uploadedAt ? 1 : a.uploadedAt > b.uploadedAt ? -1 : 0);
const oldest = <T extends { uploadedAt: string }>(a: T, b: T) => -newest(a, b);

// ---------- 共有の保存先（API） ----------

async function errorOf(res: Response): Promise<Error> {
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  // テスト用の画面では保存しない（API がないときも同じ扱い）
  if (data?.code === 'not-configured' || res.status === 404) return new NotConfigured('この画面では共有の保存先を使いません');
  return new Error(data?.error ?? `うまくいきませんでした（${res.status}）`);
}

async function apiUpload(kind: string, name: string, base64: string): Promise<StoredFile> {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, file: { name, data: base64 } }),
  });
  if (!res.ok) throw await errorOf(res);
  return (await res.json()).file as StoredFile;
}

async function apiListMonth(kind: string, month: string): Promise<StoredFile[]> {
  const res = await fetch(`${API}?month=${encodeURIComponent(month)}&kind=${encodeURIComponent(kind)}`);
  if (!res.ok) throw await errorOf(res);
  return ((await res.json()).files ?? []) as StoredFile[];
}

async function apiList(kind: string, months: string[]): Promise<StoredFile[]> {
  if (months.length === 0) return [];
  // まず1か月分で保存先が使えるかを確かめ、使えるときだけ残りの月をまとめて読む
  const first = await apiListMonth(kind, months[0]);
  const rest = await Promise.all(months.slice(1).map((m) => apiListMonth(kind, m)));
  return [first, ...rest].flat();
}

async function apiText(id: string): Promise<string> {
  const res = await fetch(`${API}/download?id=${encodeURIComponent(id)}`);
  if (!res.ok) throw await errorOf(res);
  return res.text();
}

/** 案が保存された月から今月まで（コメントを探す範囲） */
function monthsSince(designId: string, now: number): string[] {
  const m = /^designs\/(\d{4})\/(\d{2})\//.exec(designId);
  const all = recentMonths(now);
  if (!m) return all;
  const from = `${m[1]}-${m[2]}`;
  return all.filter((x) => x >= from);
}

// ---------- このブラウザ内（テスト用の画面） ----------

function readLocal(): LocalData {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '');
    if (d && Array.isArray(d.designs) && d.comments && typeof d.comments === 'object') return d as LocalData;
  } catch {
    /* 初回・壊れたデータは空として扱う */
  }
  return { designs: [], comments: {} };
}
function writeLocal(d: LocalData) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(d));
  } catch {
    throw new Error('このブラウザの保存容量がいっぱいです。古い案を減らすか、小さい HTML でお試しください');
  }
}
const localId = (now: number) => `local-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const LOCAL_USER = 'この端末';

// ---------- アプリから使う窓口 ----------

export type Store = {
  mode: Mode;
  listDesigns(): Promise<Design[]>;
  addDesign(name: string, html: string): Promise<Design>;
  getHtml(design: Design): Promise<string>;
  listComments(design: Design): Promise<Comment[]>;
  addComment(design: Design, text: string, place: string): Promise<Comment>;
};

export function sharedStore(now: () => number = Date.now): Store {
  return {
    mode: 'shared',
    async listDesigns() {
      const files = await apiList('designs', recentMonths(now()));
      return files.map((f) => ({ id: f.id, name: designNameOf(f.name), uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy })).sort(newest);
    },
    async addDesign(name, html) {
      const f = await apiUpload('designs', designFileName(name), textToBase64(html));
      return { id: f.id, name: designNameOf(f.name), uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
    },
    getHtml: (design) => apiText(design.id),
    async listComments(design) {
      const files = await apiList(commentKind(design.id), monthsSince(design.id, now()));
      const comments = await Promise.all(
        files.map(async (f) => {
          let body: { text?: unknown; place?: unknown } = {};
          try {
            body = JSON.parse(await apiText(f.id));
          } catch {
            /* 読めないものは空のコメントとして扱う */
          }
          return { id: f.id, text: String(body.text ?? ''), place: String(body.place ?? ''), uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
        }),
      );
      return comments.filter((c) => c.text).sort(oldest);
    },
    async addComment(design, text, place) {
      const f = await apiUpload(commentKind(design.id), 'comment.json', textToBase64(JSON.stringify({ text, place })));
      return { id: f.id, text, place, uploadedAt: f.uploadedAt, uploadedBy: f.uploadedBy };
    },
  };
}

export function localStore(now: () => number = Date.now): Store {
  return {
    mode: 'local',
    async listDesigns() {
      return readLocal()
        .designs.map(({ html: _html, ...d }) => d)
        .sort(newest);
    },
    async addDesign(name, html) {
      const d = readLocal();
      const t = now();
      const design = { id: localId(t), name: designNameOf(designFileName(name)), uploadedAt: new Date(t).toISOString(), uploadedBy: LOCAL_USER };
      d.designs.push({ ...design, html });
      writeLocal(d);
      return design;
    },
    async getHtml(design) {
      return readLocal().designs.find((x) => x.id === design.id)?.html ?? '';
    },
    async listComments(design) {
      return [...(readLocal().comments[design.id] ?? [])].sort(oldest);
    },
    async addComment(design, text, place) {
      const d = readLocal();
      const t = now();
      const c: Comment = { id: localId(t), text, place, uploadedAt: new Date(t).toISOString(), uploadedBy: LOCAL_USER };
      d.comments[design.id] = [...(d.comments[design.id] ?? []), c];
      writeLocal(d);
      return c;
    },
  };
}

/** 共有の保存先が使えるかを調べ、使えなければこのブラウザ内に切り替える */
export async function openStore(now: () => number = Date.now): Promise<{ store: Store; designs: Design[] }> {
  const shared = sharedStore(now);
  try {
    return { store: shared, designs: await shared.listDesigns() };
  } catch (e) {
    if (!(e instanceof NotConfigured)) throw e;
    const local = localStore(now);
    return { store: local, designs: await local.listDesigns() };
  }
}
