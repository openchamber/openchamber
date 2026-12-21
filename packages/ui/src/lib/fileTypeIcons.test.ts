import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { ensureFileTypeSymbol, getFileTypeIconHref, setFileTypeSpriteReader } from './fileTypeIcons';

const spriteRead = import('../assets/icons/file-types/sprite.svg?raw').then((module) => module.default);
setFileTypeSpriteReader(() => spriteRead);

const dom = new Window();
Object.assign(globalThis, { window: dom, document: dom.document });

const symbolMounted = async (id: string): Promise<Element> => {
  for (let attempt = 0; attempt < 100; attempt++) {
    const symbol = document.querySelector(`#oc-file-type-icon-sprite-root symbol[id="${id}"]`);
    if (symbol) return symbol;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`the symbol ${id} never mounted`);
};

// A page torn down while the sprite still loads (a closed window, a finished test) has no document to mount into.
// Runs first, while the sprite is not loaded yet.
test('a sprite that loads after the document is gone mounts nothing and throws nothing', async () => {
  ensureFileTypeSymbol('aurelia');
  Reflect.deleteProperty(globalThis, 'document');
  try {
    await spriteRead;
    for (let step = 0; step < 10; step += 1) await Promise.resolve();
  } finally {
    Object.assign(globalThis, { document: dom.document });
  }
  expect(document.getElementById('oc-file-type-icon-sprite-root')).toBeNull();
});

// iOS WebKit walks the rendered DOM on every text field focus. Rendered, the
// sprite's thousand internal `<use>` elements added about 150 ms before the
// keyboard could start (performance-engineering, references/ios-webkit.md).
// Mounted whole, the sprite also held about 14 MB of DOM in the desktop window,
// so only the symbols a page asks for are mounted.
test('only requested symbols mount, hidden, with their references and paint servers reachable', async () => {
  expect(getFileTypeIconHref('app.aurelia')).toBe('#aurelia');
  expect(getFileTypeIconHref('scene.3d', { themeVariant: 'light' })).toBe('#3d_light');
  await symbolMounted('aurelia');
  await symbolMounted('3d_light');

  const root = document.getElementById('oc-file-type-icon-sprite-root');
  if (!root) throw new Error('no sprite root');
  const [sprite, ...rendered] = Array.from(root.children);
  expect(/display:\s*none/.test(sprite.getAttribute('style') ?? '')).toBe(true);
  expect(sprite.querySelectorAll('linearGradient, radialGradient, clipPath, mask, pattern, filter')).toHaveLength(0);

  // A light variant is a `<use>` of the dark symbol, which mounts with it.
  expect(sprite.querySelector('symbol[id="3d"]')).not.toBeNull();
  // Nothing else of the sprite's two thousand symbols is in the DOM.
  expect(Array.from(sprite.querySelectorAll('symbol'), (symbol) => symbol.id).sort()).toEqual(['3d', '3d_light', 'aurelia']);

  // Every `url(#id)` a symbol paints with resolves outside the hidden sprite.
  const referenced = new Set(Array.from(sprite.innerHTML.matchAll(/url\(#([^)]+)\)/g), (match) => match[1]));
  expect(referenced.size).toBeGreaterThan(0);
  const unreachable = Array.from(referenced).filter((id) => {
    const target = document.getElementById(id);
    return !target || sprite.contains(target) || !rendered.some((holder) => holder.contains(target));
  });
  expect(unreachable).toEqual([]);

  // A symbol asked for after the sprite loaded mounts at once, in the same call.
  expect(getFileTypeIconHref('pipeline.bitbucket')).toBe('#bitbucket');
  expect(sprite.querySelector('symbol[id="bitbucket"]')).not.toBeNull();

  // An attachment chip that carries a resolved id mounts it directly; ids outside the sprite are ignored.
  ensureFileTypeSymbol('concourse');
  ensureFileTypeSymbol('not-an-icon');
  expect(sprite.querySelector('symbol[id="concourse"]')).not.toBeNull();
  expect(sprite.querySelectorAll('symbol')).toHaveLength(5);
});

