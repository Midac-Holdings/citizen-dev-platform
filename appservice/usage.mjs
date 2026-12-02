// アプリの利用回数（人気ランキング用）。App Service のサーバーで数える。
// - 「利用」＝ログインした人がアプリのページ（/<部署コード>/<アプリ名>/）を開いたこと
// - 同じ人が同じ日（日本時間）に同じアプリを何度開いても 1 回（再読み込みで増えないように）
// - 保存するのは「日付・アプリ・回数」だけ。誰が開いたかは保存しない
//   （同じ日の重複を除くための印は、その日のあいだメモリにだけ置く。ハッシュ化した値）
// - 保存先：App Service の永続ディスク（/home）上の JSON。公開（デプロイ）しても消えない
//   ファイルを指定しない（ローカル・テスト）ときはメモリだけ
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const APP_PAGE = /^\/([a-z0-9-]+)\/([a-z0-9-]+)\/(?:index\.html)?$/;
const KEEP_DAYS = 120;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間の日付（YYYY-MM-DD） */
export function jstDay(ms) {
  return new Date(ms + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** アプリのページのパスなら、そのアプリのパス（/<部署コード>/<アプリ名>/）。違えば null */
export function appPathOf(path) {
  const m = APP_PAGE.exec(path);
  return m ? `/${m[1]}/${m[2]}/` : null;
}

/**
 * file: 保存先の JSON（なければメモリだけ）
 * now: 現在時刻（テストで差し替える）
 * flushDelayMs: 記録してからファイルに書くまでの待ち時間（まとめて書く）
 */
export function createUsageStore({ file = null, now = () => Date.now(), flushDelayMs = 10_000, log = () => {} } = {}) {
  /** { 'YYYY-MM-DD': { '/cp/hpwatcher/': 3, ... } } */
  let days = {};
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved && typeof saved.days === 'object') days = saved.days;
    } catch {
      // 初回（ファイルなし）または壊れている：空から始める
    }
  }
  let seenDay = '';
  let seen = new Set();
  let timer = null;

  function flush() {
    timer = null;
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ days }));
      renameSync(tmp, file);
    } catch (e) {
      log(`usage: 保存できませんでした（${e?.message ?? e}）`);
    }
  }

  function prune(today) {
    const cutoff = jstDay(Date.parse(`${today}T00:00:00Z`) - JST_OFFSET_MS - (KEEP_DAYS - 1) * 86_400_000);
    for (const d of Object.keys(days)) if (d < cutoff) delete days[d];
  }

  return {
    /** アプリのページが開かれたことを記録する。数えたら true */
    record(appPath, userId) {
      if (!appPath || !userId) return false;
      const today = jstDay(now());
      if (today !== seenDay) {
        seenDay = today;
        seen = new Set();
        prune(today);
      }
      const mark = createHash('sha256').update(`${today}\n${appPath}\n${userId}`).digest('base64url');
      if (seen.has(mark)) return false;
      seen.add(mark);
      const bucket = (days[today] ??= {});
      bucket[appPath] = (bucket[appPath] ?? 0) + 1;
      if (file && !timer) {
        timer = setTimeout(flush, flushDelayMs);
        timer.unref?.();
      }
      return true;
    },

    /** 過去 periodDays 日（今日を含む）の利用回数。多い順 [{ path, count }] */
    ranking(periodDays = 30) {
      const today = Date.parse(`${jstDay(now())}T00:00:00Z`);
      const from = jstDay(today - JST_OFFSET_MS - (periodDays - 1) * 86_400_000);
      const totals = new Map();
      for (const [d, bucket] of Object.entries(days)) {
        if (d < from) continue;
        for (const [path, n] of Object.entries(bucket)) totals.set(path, (totals.get(path) ?? 0) + n);
      }
      return [...totals]
        .map(([path, count]) => ({ path, count }))
        .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
    },

    flush,
  };
}
