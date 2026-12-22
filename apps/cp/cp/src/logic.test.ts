import { PDFDocument } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportFileName, toRows, toXlsxBlob } from './excel';
import { extractPage } from './extract';
import { FIELDS, toValues } from './fields';
import { MAX_PAGES, checkFile, splitPages } from './pdf';

async function makePdf(widths: number[]) {
  const doc = await PDFDocument.create();
  widths.forEach((w) => doc.addPage([w, 300]));
  return doc.save();
}
afterEach(() => vi.unstubAllGlobals());

describe('項目', () => {
  it('API の上限（20項目・キーの形・ヒント200字）に収まり、キーが重複しない', () => {
    expect(FIELDS.length).toBeLessThanOrEqual(20);
    expect(new Set(FIELDS.map((f) => f.key)).size).toBe(FIELDS.length);
    for (const f of FIELDS) {
      expect(f.key).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      expect(f.hint.length).toBeLessThanOrEqual(200);
    }
  });
});

describe('PDF', () => {
  it('ページの順番どおりに1ページずつ分ける', async () => {
    const parts = await splitPages(await makePdf([201, 202, 203]));
    const widths = [];
    for (const p of parts) {
      const d = await PDFDocument.load(p);
      expect(d.getPageCount()).toBe(1);
      widths.push(d.getPage(0).getWidth());
    }
    expect(widths).toEqual([201, 202, 203]);
  });
  it('ページが多すぎる・開けない PDF は、わかる言葉で知らせる', async () => {
    await expect(splitPages(await makePdf(Array(MAX_PAGES + 1).fill(200)))).rejects.toThrow('20 ページまで');
    await expect(splitPages(new Uint8Array([1, 2, 3]))).rejects.toThrow('開けません');
  });
  it('PDF 以外と空のファイルを断る', () => {
    expect(checkFile({ name: 'a.xlsx', type: '', size: 1 })).toMatch('PDF');
    expect(checkFile({ name: 'a.pdf', type: '', size: 0 })).toMatch('空');
    expect(checkFile({ name: 'A.PDF', type: '', size: 1 })).toBeNull();
  });
});

describe('読み取り（見本版）', () => {
  it('どこにも通信せず、すべての項目に「見本」と付けて返す', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const { values } = await extractPage(new Uint8Array(1), 'a.pdf');
    for (const field of FIELDS) expect(values[field.key]).toMatch(/^【見本】/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('Excel', () => {
  it('項目と内容を縦に並べ、読み取れなかったページはその旨を書く', () => {
    const rows = toRows({ page: 1, values: toValues({ kofu_no: '00123' }) });
    expect(rows).toHaveLength(FIELDS.length + 1);
    expect(rows[2]).toEqual(['交付番号', '00123']);
    expect(toRows({ page: 2, values: null })[1][0]).toContain('読み取れませんでした');
  });
  it('.xlsx（ZIP 形式）を作る', async () => {
    const blob = await toXlsxBlob([{ page: 1, values: toValues() }, { page: 2, values: null }]);
    expect(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()).subarray(0, 2))).toBe('PK');
  });
  it('元の PDF の名前を使う', () => expect(exportFileName('12月分.PDF')).toBe('12月分_見本.xlsx'));
});
