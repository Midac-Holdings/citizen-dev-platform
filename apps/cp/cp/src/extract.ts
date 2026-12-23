// 【見本版】AI 読み取りの登録（ai-document）が済むまで、画面と流れを確かめるための仮の結果を返す。
// PDF はどこにも送らない。登録後に、このコミットを取り消して本物の読み取りに戻す。
import { FIELDS, toValues, type Values } from './fields';

const SAMPLE: Partial<Values> = {
  kofu_date: '令和8年12月1日',
  kofu_no: '00000000000',
  haishutsu_name: '見本建設株式会社',
  haishutsu_address: '見本県見本市1-2-3',
  shurui: '廃プラスチック類',
  suryo: '2.5 m3',
  nisugata: 'バラ',
};

export async function extractPage(_bytes: Uint8Array, _name: string): Promise<{ values: Values; note: string }> {
  const values = toValues(SAMPLE);
  for (const f of FIELDS) values[f.key] = `【見本】${values[f.key]}`;
  return { values, note: '' };
}
