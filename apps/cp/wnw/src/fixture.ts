// テスト用：Yahoo!ファイナンスの時系列ページに似た HTML と、基盤の読み取り API のにせもの。

export type Row = { date: string; close: number };

/** today（YYYY-MM-DD）から過去へ、平日だけ n 日分（新しい順）。終値は 1000 から少しずつ動く */
export function makeRows(today: string, n: number): Row[] {
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  const rows: Row[] = [];
  let i = 0;
  while (rows.length < n) {
    const wd = t.getDay();
    if (wd !== 0 && wd !== 6) {
      const ds = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      rows.push({ date: ds, close: 1000 + ((i * 37) % 200) });
      i++;
    }
    t.setDate(t.getDate() - 1);
  }
  return rows;
}

const jp = (d: string) => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;
const num = (n: number) => n.toLocaleString('en-US');

/** 時系列ページ（表）の HTML */
export function historyHtml(rows: Row[], extra = ''): string {
  const body = rows
    .map(
      (r) =>
        `<tr><th><time>${jp(r.date)}</time></th><td><span>${num(r.close - 5)}</span></td><td>${num(r.close + 10)}</td><td>${num(r.close - 10)}</td><td><span>${num(r.close)}</span></td><td>12,300</td><td>${num(r.close)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html><body><table><thead><tr><th>日付</th><th>始値</th><th>高値</th><th>安値</th><th>終値</th><th>出来高</th><th>調整後終値*</th></tr></thead><tbody>${extra}${body}</tbody></table></body></html>`;
}

type Fake = typeof fetch & { calls: string[] };

/** 読み取り API のにせもの。page パラメータで 20 行ずつ返す */
export function fakeFetch(all: Row[], opts: { fetchedAt?: string; fail?: { status: number; error: string } } = {}): Fake {
  const calls: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const s = String(input);
    calls.push(s);
    if (opts.fail) return new Response(JSON.stringify({ error: opts.fail.error }), { status: opts.fail.status });
    const target = new URL(decodeURIComponent(s.split('?url=')[1]));
    const page = Number(target.searchParams.get('page') ?? '1');
    const rows = all.slice((page - 1) * 20, page * 20);
    return new Response(
      JSON.stringify({ url: target.href, finalUrl: target.href, status: 200, contentType: 'text/html', body: historyHtml(rows), fetchedAt: opts.fetchedAt ?? '2026-12-03T06:30:00.000Z', cached: false }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as Fake;
  f.calls = calls;
  return f;
}
