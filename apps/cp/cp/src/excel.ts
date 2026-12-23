// 読み取り結果を Excel にする。PDF の1ページ＝1シート
import writeExcelFile, { type Row } from 'write-excel-file/universal-single-thread';
import { FIELDS, type Values } from './fields';

export type SheetInput = { page: number; values: Values | null };

export function toRows({ values }: SheetInput): string[][] {
  if (!values) return [['項目', '読み取った内容'], ['（このページは読み取れませんでした）', '']];
  return [['項目', '読み取った内容'], ...FIELDS.map((f) => [f.label, values[f.key]])];
}

export function toXlsxBlob(pages: SheetInput[]): Promise<Blob> {
  return writeExcelFile(
    pages.map((p) => ({
      sheet: `${p.page}ページ`,
      columns: [{ width: 26 }, { width: 70 }],
      data: toRows(p).map(
        // すべて文字として書く（交付番号の桁落ちや、数式としての実行を防ぐ）
        (row, r): Row => row.map((value, c) => ({ type: String, value, wrap: true, alignVertical: 'top', ...(r === 0 || c === 0 ? { fontWeight: 'bold' } : {}) })),
      ),
    })),
  ).toBlob();
}

export function exportFileName(pdfName: string): string {
  return `${pdfName.replace(/\.pdf$/i, '')}_読み取り.xlsx`;
}
