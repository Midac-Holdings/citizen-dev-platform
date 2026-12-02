import { Fragment, type ReactNode } from 'react';
import type { AppCategory } from '../data/apps';
import type { CategoryFilter } from '../lib/filterApps';

interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  categories: readonly AppCategory[];
  category: CategoryFilter;
  onCategoryChange: (category: CategoryFilter) => void;
  /** カテゴリの並びに差し込むボタン（「管理」の左。「管理」がなければ最後） */
  extraChip?: ReactNode;
}

export function SearchControls({ query, onQueryChange, categories, category, onCategoryChange, extraChip }: Props) {
  const options: CategoryFilter[] = ['all', ...categories];
  const extraBefore: CategoryFilter | null = options.includes('管理') ? '管理' : null;
  return (
    <section className="controls" aria-label="アプリの検索と絞り込み">
      <label className="search">
        <span className="search__icon" aria-hidden="true">🔍</span>
        <input
          type="search"
          placeholder="アプリ名で検索"
          aria-label="アプリ名で検索"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
      </label>
      <div className="chips" role="group" aria-label="カテゴリで絞り込み">
        {options.map((option) => (
          <Fragment key={option}>
            {option === extraBefore && extraChip}
            <button
              type="button"
              aria-pressed={option === category}
              className={option === category ? 'chip is-active' : 'chip'}
              onClick={() => onCategoryChange(option)}
            >
              {option === 'all' ? 'すべて' : option}
            </button>
          </Fragment>
        ))}
        {extraBefore === null && extraChip}
      </div>
    </section>
  );
}
