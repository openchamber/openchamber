import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { afterEach, beforeEach } from 'node:test';
import { shouldUseLinuxTransparency } from './linux-window-transparency.mjs';

let themesDir;
beforeEach(() => { themesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-window-themes-')); });
afterEach(() => fs.rmSync(themesDir, { recursive: true, force: true }));

const opaque = { background: '#101418', muted: 'hsl(210 50% 20%)', elevated: 'black' };
const writeTheme = (name, surface) => fs.writeFileSync(path.join(themesDir, name), JSON.stringify({ colors: { surface } }));
const transparent = (window = {}) => shouldUseLinuxTransparency({ platform: 'linux', frameless: true, themesDir, ...window });

test('one installed theme with a see-through surface is enough', () => {
  writeTheme('solid.json', opaque);
  assert.equal(transparent(), false);
  for (const surface of [{ background: '#10141880' }, { muted: 'rgb(16 20 24 / 0.8)' }, { elevated: 'hsl(210 50% 20% / 40%)' }]) {
    writeTheme('glass.json', { ...opaque, ...surface });
    assert.equal(transparent(), true);
  }
});

test('missing, unreadable and unresolved themes stay opaque without hiding a valid one', () => {
  assert.equal(transparent({ themesDir: path.join(themesDir, 'missing') }), false);
  fs.writeFileSync(path.join(themesDir, 'broken.json'), '{');
  fs.writeFileSync(path.join(themesDir, 'empty.json'), 'null');
  writeTheme('mixed.json', { ...opaque, background: 'color-mix(in srgb, #123456 40%, transparent)', muted: 7 });
  writeTheme('notes.txt', { background: '#10141880' });
  assert.equal(transparent(), false);
  writeTheme('z-glass.json', { background: '#10141880' });
  assert.equal(transparent(), true);
});

test('native frames and other platforms stay opaque with a see-through theme', () => {
  writeTheme('glass.json', { background: '#10141880' });
  assert.equal(transparent({ frameless: false }), false);
  for (const platform of ['darwin', 'win32']) assert.equal(transparent({ platform }), false);
});
