// マニフェストから読み取る項目（AI 読み取り API の上限が20項目）。
// 担当者の氏名（個人情報）は読み取らない。
export const FIELDS = [
  { key: 'kofu_date', label: '交付年月日', hint: '書かれているとおりに' },
  { key: 'kofu_no', label: '交付番号', hint: '数字を1桁も省略しない' },
  { key: 'haishutsu_name', label: '排出事業者の名称', hint: '会社名だけ。住所や担当者の氏名は書かない' },
  { key: 'haishutsu_address', label: '排出事業者の住所', hint: '住所だけ' },
  { key: 'haishutsu_tel', label: '排出事業者の電話番号', hint: '電話番号だけ' },
  { key: 'jigyojo_name', label: '排出事業場の名称', hint: '事業場名だけ。住所や担当者の氏名は書かない' },
  { key: 'jigyojo_address', label: '排出事業場の住所', hint: '所在地だけ' },
  { key: 'jigyojo_tel', label: '排出事業場の電話番号', hint: '電話番号だけ' },
  { key: 'shurui', label: '廃棄物の種類', hint: 'チェックや丸が付いているもの、手書きされたもの。印刷されているだけの選択肢は書かない' },
  { key: 'meisho', label: '廃棄物の名称', hint: '産業廃棄物の名称欄' },
  { key: 'suryo', label: '数量', hint: '単位も書く' },
  { key: 'nisugata', label: '荷姿', hint: '荷姿欄' },
  { key: 'shobun_hoho', label: '処分方法', hint: '処分方法欄' },
  { key: 'unpan_gyosha', label: '運搬業者', hint: '運搬受託者の会社名と住所。担当者の氏名は書かない' },
  { key: 'shobun_gyosha', label: '処分業者', hint: '処分受託者の会社名と住所。担当者の氏名は書かない' },
  { key: 'unpan_saki', label: '運搬先', hint: '運搬先の事業場の名称と所在地' },
  { key: 'unpan_date', label: '運搬が終わった日', hint: '運搬終了年月日' },
  { key: 'shobun_date', label: '処分が終わった日', hint: '処分終了年月日。最終処分終了年月日とは区別する' },
  { key: 'saishu_basho', label: '最終処分の場所', hint: '最終処分を行った場所。なければ最終処分の予定場所' },
  { key: 'biko', label: '備考', hint: '備考・通信欄。担当者の氏名は書かない' },
] as const;

export type FieldKey = (typeof FIELDS)[number]['key'];
export type Values = Record<FieldKey, string>;

export function toValues(raw: Record<string, unknown> = {}): Values {
  return Object.fromEntries(FIELDS.map((f) => [f.key, typeof raw[f.key] === 'string' ? raw[f.key] : ''])) as Values;
}
