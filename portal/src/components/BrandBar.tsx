import type { ReactNode } from 'react';

/** 全ページ共通の上部バー（MIDAC ロゴ） */
export function BrandBar({ children }: { children?: ReactNode }) {
  return (
    <div className="brand-bar">
      <div className="brand-bar__inner">
        <a className="brand-bar__home" href="/" aria-label="Midac市民アプリポータル トップへ">
          <img className="brand-bar__logo" src="/midac-logo.png" alt="MIDAC" width="152" height="50" />
          <span className="brand-bar__divider" aria-hidden="true" />
          <span className="brand-bar__name">市民アプリポータル</span>
        </a>
        {children && <div className="brand-bar__actions">{children}</div>}
      </div>
    </div>
  );
}
