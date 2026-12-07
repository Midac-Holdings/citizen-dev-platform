// Excel ファイル（.xlsx）を読む。外部の部品は使わず、ブラウザの機能だけで読む。
import type { Table } from './table';

type ZipEntry = { name: string; method: number; compressedSize: number; offset: number };

function u16(b: Uint8Array, i: number) {
  return b[i] | (b[i + 1] << 8);
}
function u32(b: Uint8Array, i: number) {
  return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
}

/** ZIP の目次を読む */
function zipEntries(b: Uint8Array): ZipEntry[] {
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (u32(b, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Excel ファイル（.xlsx）として読めませんでした');
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  const entries: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10);
    const compressedSize = u32(b, p + 20);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const offset = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, compressedSize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(data);
      c.close();
    },
  }).pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readEntry(b: Uint8Array, e: ZipEntry): Promise<string> {
  const start = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  const raw = b.subarray(start, start + e.compressedSize);
  const data = e.method === 0 ? raw : await inflateRaw(raw);
  return new TextDecoder().decode(data);
}

function byLocalName(parent: Document | Element, name: string): Element[] {
  return Array.from(parent.getElementsByTagNameNS('*', name));
}

/** 共有文字列（ふりがな rPh は除く） */
function sharedStrings(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return byLocalName(doc, 'si').map((si) =>
    byLocalName(si, 't')
      .filter((t) => !(t.parentElement && t.parentElement.localName === 'rPh'))
      .map((t) => t.textContent ?? '')
      .join(''),
  );
}

/** "B12" の列番号（0始まり） */
function colIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetTable(xml: string, strings: string[]): Table {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const table: Table = [];
  for (const row of byLocalName(doc, 'row')) {
    const out: string[] = [];
    let next = 0;
    for (const c of byLocalName(row, 'c')) {
      const ref = c.getAttribute('r');
      const idx = ref ? colIndex(ref) : next;
      next = idx + 1;
      const type = c.getAttribute('t');
      const v = byLocalName(c, 'v')[0]?.textContent ?? '';
      let value: string;
      if (type === 's') value = strings[Number(v)] ?? '';
      else if (type === 'inlineStr') value = byLocalName(c, 't').map((t) => t.textContent ?? '').join('');
      else value = v;
      while (out.length < idx) out.push('');
      out[idx] = value.trim();
    }
    if (out.some((v) => v !== '')) table.push(out);
  }
  return table;
}

/** .xlsx の全シートを表として読む（シートの順番どおり） */
export async function readXlsx(bytes: Uint8Array): Promise<Table[]> {
  const entries = zipEntries(bytes);
  const find = (name: string) => entries.find((e) => e.name === name);
  const ss = find('xl/sharedStrings.xml');
  const strings = ss ? sharedStrings(await readEntry(bytes, ss)) : [];
  const sheets = entries
    .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))
    .sort((a, b) => Number(a.name.match(/\d+/)![0]) - Number(b.name.match(/\d+/)![0]));
  const tables: Table[] = [];
  for (const s of sheets) tables.push(sheetTable(await readEntry(bytes, s), strings));
  return tables.filter((t) => t.length > 0);
}
