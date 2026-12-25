import { spawnSync } from 'node:child_process';
import { expect, test } from 'bun:test';
import { getFiletypeFromFileName } from '@pierre/diffs';
import { isSupportedLanguage } from '@pierre/highlights';

import { DIFFS_HIGHLIGHTER, toDiffsLanguage } from './diffsHighlighter';

test('runs Highlights where WebAssembly with SIMD is available', () => {
  expect(DIFFS_HIGHLIGHTER).toBe('highlights');
});

test('files Highlights has no lexer for take a close relative', () => {
  for (const [name, lang] of [
    ['views/page.html.erb', 'html'],
    ['templates/card.hbs', 'html'],
    ['.env', 'bash'],
    ['setup.cfg', 'toml'],
    ['app.properties', 'toml'],
    ['.editorconfig', 'toml'],
    ['src/main.ts', 'typescript'],
  ]) {
    expect(getFiletypeFromFileName(name)).toBe(lang);
    expect(isSupportedLanguage(lang)).toBe(true);
  }
  expect(toDiffsLanguage('ini')).toBe('toml');
  expect(toDiffsLanguage('typescript')).toBe('typescript');
  expect(toDiffsLanguage(null)).toBeUndefined();
});

test('runs Shiki when synchronous WebAssembly modules over 4 KiB are blocked', () => {
  const adapter = new URL('./diffsHighlighter.ts', import.meta.url);
  const result = spawnSync(process.execPath, ['--eval', `
    const NativeModule = WebAssembly.Module;
    WebAssembly.Module = class extends NativeModule {
      constructor(bytes) {
        if (bytes.byteLength > 4096) throw new RangeError('Synchronous WASM size limit');
        super(bytes);
      }
    };
    const { DIFFS_HIGHLIGHTER } = await import(${JSON.stringify(adapter.href)});
    console.log(DIFFS_HIGHLIGHTER);
  `], { encoding: 'utf8' });

  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toBe('shiki-js');
});
