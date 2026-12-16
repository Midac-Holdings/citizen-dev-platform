// ファイル・貼り付けから表を取り出す。ファイルはブラウザの中だけで読み、どこにも送らない。
import { tablesFromHtml } from './html';
import { decodeBytes, parseDelimited, type Table } from './table';
import { readXlsx } from './xlsx';

export class ReadError extends Error {}

/** 「1ファイルにまとめて保存」したページ（.mhtml）は、文字が =XX の形に変換されているので元に戻す */
export function decodeMhtml(bytes: Uint8Array): string {
  const raw = new TextDecoder('latin1').decode(bytes).replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const hex = raw[i] === '=' ? raw.slice(i + 1, i + 3) : '';
    if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else out.push(raw.charCodeAt(i) & 0xff);
  }
  return decodeBytes(new Uint8Array(out));
}

/** ファイルの中身（バイト列）と名前から、表を取り出す */
export async function tablesFromBytes(name: string, bytes: Uint8Array): Promise<Table[]> {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (ext === 'pdf') {
    throw new ReadError('PDF は読み込めません。PDF を開いて表の部分を選んでコピーし、「貼り付けて入れる」欄に貼り付けてください。');
  }
  if (ext === 'xls') {
    throw new ReadError('古い形式の Excel（.xls）は読み込めません。Excel で開いて「.xlsx」形式で保存し直すか、表をコピーして貼り付けてください。');
  }
  // .xlsx は先頭が "PK"（ZIP 形式）
  if (ext === 'xlsx' || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    try {
      return await readXlsx(bytes);
    } catch {
      throw new ReadError('Excel ファイルを読み込めませんでした。ファイルが開けるか確認してください。');
    }
  }
  const text = ext === 'mhtml' || ext === 'mht' ? decodeMhtml(bytes) : decodeBytes(bytes);
  if (['html', 'htm', 'mhtml', 'mht'].includes(ext) || /<table[\s>]/i.test(text)) {
    const tables = tablesFromHtml(text);
    if (tables.length) return tables;
  }
  return [parseDelimited(text)];
}

export async function tablesFromFile(file: File): Promise<Table[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return tablesFromBytes(file.name, bytes);
}

/** 画面の表をコピーして貼り付けた文字（タブ区切り）から表を取り出す */
export function tablesFromPaste(text: string): Table[] {
  return [parseDelimited(text)];
}
