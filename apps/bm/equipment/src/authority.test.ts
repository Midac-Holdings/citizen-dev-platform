import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, describeRange, parseMembersCsv, parseRulesCsv, routeFor, rulesToCsv } from './authority';

describe('決裁権限の表（職務権限規程 別表１：書籍・事務用品・その他什器の購入）', () => {
  it('5万円以下は G長 の決裁だけ', () => {
    expect(routeFor(50000, DEFAULT_RULES)).toEqual([{ kind: '決裁', role: 'G長' }]);
  });

  it('5万円超～50万円以下は 副部長・次長 → 総務部長（合議） → 部長・室長', () => {
    expect(routeFor(50001, DEFAULT_RULES).map((s) => s.role)).toEqual(['副部長・次長', '総務部長', '部長・室長']);
    expect(routeFor(500000, DEFAULT_RULES).map((s) => s.role)).toEqual(['副部長・次長', '総務部長', '部長・室長']);
  });

  it('50万円超は 部長・室長 → 総務部長（合議） → 社長', () => {
    expect(routeFor(500001, DEFAULT_RULES).map((s) => s.role)).toEqual(['部長・室長', '総務部長', '社長']);
  });

  it('金額の範囲を読みやすく表示する', () => {
    expect(DEFAULT_RULES.map((_, i) => describeRange(DEFAULT_RULES, i))).toEqual([
      '50,000円以下',
      '50,000円超～500,000円以下',
      '500,000円超',
    ]);
  });

  it('CSV に書き出して読み直すと同じ表になる', () => {
    const parsed = parseRulesCsv(rulesToCsv(DEFAULT_RULES));
    expect(parsed).toEqual({ rules: DEFAULT_RULES });
  });

  it('Excel からのコピー（タブ区切り・「円」付き）も読める', () => {
    const parsed = parseRulesCsv('50000円\t\t\tG長\n\t\t\t社長');
    expect(parsed).toEqual({
      rules: [
        { upTo: 50000, drafter: null, council: null, decider: 'G長' },
        { upTo: null, drafter: null, council: null, decider: '社長' },
      ],
    });
  });

  it('並び順や最後の行がおかしい表はエラーになる', () => {
    expect(parseRulesCsv('500,,,G長\n100,,,社長\n,,,社長')).toEqual({ error: '上限金額は、上の行から小さい順に並べてください' });
    expect(parseRulesCsv('500,,,G長')).toEqual({ error: '最後の行の上限金額は空欄（上限なし）にしてください' });
  });

  it('名前・メールアドレス・グレードの名簿を読む（大文字・小文字は区別しない）', () => {
    expect(parseMembersCsv('名前,メールアドレス,グレード\n見本 太郎,A@Example.com,社長')).toEqual({
      members: { 'a@example.com': { name: '見本 太郎', grade: '社長' } },
    });
    expect(parseMembersCsv('b@example.com,G長')).toEqual({ members: { 'b@example.com': { name: '', grade: 'G長' } } });
    expect(parseMembersCsv('見本 太郎,b@example.com,課長')).toEqual({ error: '1行目：グレード「課長」は一覧にありません' });
    expect(parseMembersCsv('abc,社長')).toEqual({ error: '1行目：メールアドレスの形ではありません' });
  });
});
