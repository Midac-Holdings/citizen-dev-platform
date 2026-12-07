// テスト用の架空のデータ（実在の人・番号ではない）
import { deflateRawSync } from 'node:zlib';

/** サイトの申込一覧を書き出した CSV（架空） */
export const APPLICATIONS_CSV = [
  '申込日,会員番号,氏名,メニュー名,補助金額',
  '2026/11/05,000123,架空 太郎,スポーツクラブ利用,"3,000"',
  '2026/11/12,000456,見本 花子,人間ドック補助,"¥10,000"',
  '2026/11/20,999999,試験 次郎,映画チケット,500円',
  '合計,,,,"13,500"',
].join('\r\n');

/** 申込一覧の画面の表をコピーしたもの（タブ区切り・架空） */
export const APPLICATIONS_PASTE = [
  '申込日\t会員番号\t氏名\tメニュー名\t補助金額（円）\t状況',
  '2026年11月5日\t123\t架空 太郎\tスポーツクラブ利用\t3,000\t受付済',
  '2026年11月12日\t000456\t見本 花子\t人間ドック補助\t10,000\t受付済',
].join('\n');

/** 保存したページ（HTML・架空） */
export const APPLICATIONS_HTML = `<!doctype html><html><head><script>window.x = 1;</script></head><body>
<table><tr><td>メニュー</td><td>ホーム</td></tr></table>
<table class="list">
 <thead><tr><th>申込日</th><th>会員番号</th><th>氏名</th><th>メニュー名</th><th>補助金額</th></tr></thead>
 <tbody>
  <tr><td>2026/11/05</td><td>000123</td><td>架空 太郎</td><td>スポーツクラブ利用</td><td>3,000円</td></tr>
  <tr><td>2026/11/12</td><td>000456</td><td>見本 花子</td><td>人間ドック補助</td><td>10,000円</td></tr>
 </tbody>
</table></body></html>`;

/** 職員一覧（架空）。会員番号の列なし → 職員番号で突き合わせる */
export const EMPLOYEES_ROWS: string[][] = [
  ['職員一覧（架空）', '', ''],
  ['職員番号', '氏名', '所属'],
  ['000123', '架空 太郎', '総務部人事G'],
  ['000456', '見本 花子', '経理部'],
];

function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** テスト用に、小さな ZIP（.xlsx）を作る */
export function makeZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  const push = (arr: number[], n: number, size: number) => {
    for (let i = 0; i < size; i++) arr.push((n >>> (8 * i)) & 0xff);
  };
  let count = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = enc.encode(text);
    const comp = new Uint8Array(deflateRawSync(data));
    const nameBytes = enc.encode(name);
    const offset = locals.length;
    const crc = crc32(data);
    push(locals, 0x04034b50, 4); push(locals, 20, 2); push(locals, 0, 2); push(locals, 8, 2); push(locals, 0, 4);
    push(locals, crc, 4); push(locals, comp.length, 4); push(locals, data.length, 4); push(locals, nameBytes.length, 2); push(locals, 0, 2);
    locals.push(...nameBytes, ...comp);
    push(central, 0x02014b50, 4); push(central, 20, 2); push(central, 20, 2); push(central, 0, 2); push(central, 8, 2); push(central, 0, 4);
    push(central, crc, 4); push(central, comp.length, 4); push(central, data.length, 4); push(central, nameBytes.length, 2);
    push(central, 0, 2); push(central, 0, 2); push(central, 0, 2); push(central, 0, 2); push(central, 0, 4); push(central, offset, 4);
    central.push(...nameBytes);
    count++;
  }
  const end: number[] = [];
  push(end, 0x06054b50, 4); push(end, 0, 2); push(end, 0, 2); push(end, count, 2); push(end, count, 2);
  push(end, central.length, 4); push(end, locals.length, 4); push(end, 0, 2);
  return new Uint8Array([...locals, ...central, ...end]);
}

/** 行の配列から、テスト用の .xlsx を作る（名前空間は省略。読み取り側は要素名だけで読む）。数字だけの値は数値のセル、それ以外は共有文字列（ふりがな付き） */
export function makeXlsx(rows: string[][], extraSheet?: string[][]): Uint8Array {
  const strings: string[] = [];
  const sheet = (rs: string[][]) => {
    const body = rs
      .map((r, ri) => `<row r="${ri + 1}">${r
        .map((v, ci) => {
          if (v === '') return '';
          const ref = `${String.fromCharCode(65 + ci)}${ri + 1}`;
          if (/^[1-9]\d*$/.test(v)) return `<c r="${ref}"><v>${v}</v></c>`;
          strings.push(v);
          return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`;
        })
        .join('')}</row>`)
      .join('');
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${body}</sheetData></worksheet>`;
  };
  const files: Record<string, string> = {};
  if (extraSheet) files['xl/worksheets/sheet1.xml'] = sheet(extraSheet);
  files[`xl/worksheets/sheet${extraSheet ? 2 : 1}.xml`] = sheet(rows);
  files['xl/sharedStrings.xml'] = `<?xml version="1.0" encoding="UTF-8"?><sst>${strings
    .map((s) => `<si><t>${s}</t><rPh sb="0" eb="1"><t>フリガナ</t></rPh></si>`)
    .join('')}</sst>`;
  return makeZip(files);
}
