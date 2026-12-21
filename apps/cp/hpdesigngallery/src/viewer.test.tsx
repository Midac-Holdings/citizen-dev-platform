import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from './App';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('DesignFrame（アプリ側）', () => {
  it('viewer.html の準備の合図を受けてから HTML を渡す。ほかの窓からの合図は無視する', () => {
    const { container } = render(<DesignFrame title="案" html="<h1>A</h1>" />);
    const frame = container.querySelector('iframe')!;
    const win = frame.contentWindow!;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'viewer-ready' }, source: window }));
    expect(post).not.toHaveBeenCalled();

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'viewer-ready' }, source: win }));
    expect(post).toHaveBeenCalledWith({ type: 'design', html: '<h1>A</h1>' }, '*');
  });
});

describe('viewer.js（表示用ページ側）', () => {
  it('親（同じサイト）から受け取った HTML を、sandbox の iframe に表示する', async () => {
    const ready = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {});
    // @ts-expect-error 型のない素の JavaScript（public/ のファイルはそのまま配る）
    await import('../public/viewer.js');
    expect(ready).toHaveBeenCalledWith({ type: 'viewer-ready' }, location.origin);

    // 違う出どころからは受け取らない
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'design', html: '<p>x</p>' }, origin: 'https://evil.example', source: window.parent }));
    expect(document.querySelector('iframe')).toBeNull();

    window.dispatchEvent(new MessageEvent('message', { data: { type: 'design', html: '<p>ok</p>' }, origin: location.origin, source: window.parent }));
    const f = document.querySelector('iframe')!;
    expect(f.getAttribute('sandbox')).toBe('allow-scripts allow-popups allow-popups-to-escape-sandbox');
    // リンク用の小さなスクリプトを足して表示する（中身はそのまま）
    const doc = f.getAttribute('srcdoc')!;
    expect(doc).toMatch(/^<script>\(function\(\)\{addEventListener\("click"/);
    expect(doc.endsWith('<p>ok</p>')).toBe(true);

    // 2回目は差し替える。<head> があれば、その直後に足す（<!doctype> より前には入れない）
    const page = '<!doctype html><html><head><title>t</title></head><body><a href="#a">a</a></body></html>';
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'design', html: page }, origin: location.origin, source: window.parent }));
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    const doc2 = document.querySelector('iframe')!.getAttribute('srcdoc')!;
    expect(doc2.startsWith('<!doctype html><html><head><script>')).toBe(true);
    expect(doc2).toContain('</script><title>t</title>');
  });
});
