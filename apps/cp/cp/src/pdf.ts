// PDF をブラウザの中で1ページずつの PDF に分ける
import { PDFDocument } from 'pdf-lib';

export const MAX_PAGES = 20;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** 分ける前の確認。問題があればエラー文、なければ null */
export function checkFile(file: { name: string; type: string; size: number }): string | null {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) return 'PDF ファイルを選んでください。';
  if (file.size === 0) return 'ファイルが空です。';
  if (file.size > MAX_FILE_BYTES) return 'ファイルが大きすぎます（50MB まで）。PDF を分けてからお試しください。';
  return null;
}

export async function splitPages(bytes: Uint8Array): Promise<Uint8Array[]> {
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes);
  } catch {
    throw new Error('この PDF は開けません。パスワードが付いているか、ファイルが壊れている可能性があります。');
  }
  const count = src.getPageCount();
  if (count > MAX_PAGES) throw new Error(`この PDF は ${count} ページあります。1回に読み取れるのは ${MAX_PAGES} ページまでです。PDF を分けてからお試しください。`);
  if (count === 1) return [bytes];
  const pages: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const doc = await PDFDocument.create();
    const [page] = await doc.copyPages(src, [i]);
    doc.addPage(page);
    pages.push(await doc.save());
  }
  return pages;
}
