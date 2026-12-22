import type { KeyboardEvent } from 'react';

/** 入力欄の例（placeholder）から、そのまま入れられる文を取り出す（先頭の「例：」を外す） */
export function sampleOf(placeholder: string): string {
  return placeholder.replace(/^例：/, '').trim();
}

/** 空欄で Tab キーを押すと、薄い字の例をそのまま入れる（カーソルはその欄に残る。もう一度 Tab で次へ） */
export const acceptSampleWith = (set: (sample: string) => void) => (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
  if (e.key !== 'Tab' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
  const el = e.currentTarget;
  if (el.value !== '') return;
  const sample = sampleOf(el.placeholder);
  if (!sample) return;
  e.preventDefault();
  set(sample);
};
