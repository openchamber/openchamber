import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openZipArchive, writeStoredZip } from './theme-archive.js';
import { ThemePackageError } from './theme-package.js';
import { createThemeRuntime } from './theme-runtime.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const WOFF2 = Buffer.concat([Buffer.from('wOF2', 'latin1'), Buffer.alloc(12, 7)]);

const theme = (id, extra = {}) => ({
  metadata: { id, name: `Theme ${id}`, variant: 'dark' },
  colors: {
    primary: { base: '#ffffff' },
    surface: { background: '#000000', foreground: '#ffffff', muted: '#111111', mutedForeground: '#eeeeee', elevated: '#222222' },
    interactive: { border: '#444444' },
    status: { error: '#ff0000', warning: '#ffaa00', success: '#00ff00', info: '#0000ff' },
    syntax: { base: { keyword: '#111111', string: '#222222', number: '#333333', function: '#444444', variable: '#555555', type: '#666666', comment: '#777777', operator: '#888888' } },
  },
  ...extra,
});

const pack = (json, files = {}, jsonName = 'theme.json') => writeStoredZip([
  { name: jsonName, data: Buffer.from(JSON.stringify(json)) },
  ...Object.entries(files).map(([name, data]) => ({ name, data })),
]);

const errorCode = async (promise) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ThemePackageError) return error.code;
    throw error;
  }
  return null;
};

describe('theme packages', () => {
  let themesDir;
  let runtime;

  const install = async (bytes, replace = false, target = runtime) => {
    const { digest, conflict } = await target.inspectThemePackage(bytes);
    return target.installThemePackage(bytes, { digest, replace: replace && conflict ? { id: conflict.id, revision: conflict.revision } : null });
  };
  const owned = (names, prefix) => names.filter((name) => name.startsWith(prefix)).map((name) => name.replace(/-[0-9a-f]{8}\./, '-<hash>.')).sort();

  beforeEach(async () => {
    themesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-theme-pack-'));
    runtime = createThemeRuntime({ fsPromises: fs, path, themesDir, maxThemeJsonBytes: 512 * 1024, logger: { warn: () => {} } });
  });

  afterEach(async () => {
    await fs.rm(themesDir, { recursive: true, force: true });
  });

  it('installs the theme with its picture and fonts under names owned by the theme id', async () => {
    const bytes = pack(
      theme('forest', { background: { image: 'photo.png' }, fontFiles: { ui: 'body.woff2' }, backgroundImageRevision: 'forged' }),
      { 'photo.png': PNG, 'body.woff2': WOFF2, 'README.md': Buffer.from('hi') },
    );
    const preview = await runtime.inspectThemePackage(bytes);
    expect(preview).toMatchObject({ theme: { metadata: { id: 'forest' } }, conflict: null });
    expect(await fs.readdir(themesDir)).toEqual([]);

    const installed = await runtime.installThemePackage(bytes, { digest: preview.digest, replace: null });
    expect(installed.metadata.id).toBe('forest');
    expect(installed.background.image).toMatch(/^forest-background-[0-9a-f]{8}\.png$/);
    expect(installed.fontFiles.ui).toMatch(/^forest-ui-[0-9a-f]{8}\.woff2$/);
    expect(installed.backgroundImageRevision).toMatch(/^forest-background-[0-9a-f]{8}\.png-68-\d+$/);
    expect(owned(await fs.readdir(themesDir), 'forest')).toEqual(['forest-background-<hash>.png', 'forest-ui-<hash>.woff2', 'forest.json']);
    expect(await runtime.readThemeBackgroundImage('forest')).toMatchObject({ bytes: PNG, type: 'image/png' });
  });

  it('replaces a theme only when asked for that id and only with the inspected package', async () => {
    await install(pack(theme('forest', { background: { image: 'a.png' } }), { 'a.png': PNG }));
    const next = pack(theme('forest', { fontFiles: { code: 'mono.woff2' } }), { 'mono.woff2': WOFF2 });
    const preview = await runtime.inspectThemePackage(next);
    expect(preview.conflict).toEqual({ id: 'forest', name: 'Theme forest', locked: false, revision: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const agreed = { id: 'forest', revision: preview.conflict.revision };
    expect(await errorCode(runtime.installThemePackage(next, { digest: preview.digest, replace: null }))).toBe('conflict');
    expect(await errorCode(runtime.installThemePackage(next, { digest: preview.digest, replace: { ...agreed, id: 'other' } }))).toBe('conflict');
    expect(await errorCode(runtime.installThemePackage(pack(theme('forest')), { digest: preview.digest, replace: agreed }))).toBe('changed');
    expect(await errorCode(runtime.installThemePackage(next, { digest: preview.digest, replace: { ...agreed, revision: 'f'.repeat(64) } }))).toBe('changed');

    await runtime.installThemePackage(next, { digest: preview.digest, replace: agreed });
    expect(owned(await fs.readdir(themesDir), 'forest')).toEqual(['forest-code-<hash>.woff2', 'forest.json']);
  });

  it('never replaces a theme that lives in a file of another name or a file holding another theme', async () => {
    await fs.writeFile(path.join(themesDir, 'handmade.json'), JSON.stringify(theme('forest')));
    expect((await runtime.inspectThemePackage(pack(theme('forest')))).conflict).toMatchObject({ locked: true });
    expect(await errorCode(install(pack(theme('forest')), true))).toBe('locked');

    await fs.writeFile(path.join(themesDir, 'lake.json'), JSON.stringify(theme('other-id')));
    expect(await errorCode(install(pack(theme('lake')), true))).toBe('locked');
    expect((await fs.readdir(themesDir)).sort()).toEqual(['handmade.json', 'lake.json']);
  });

  it('leaves other themes and their files alone when it cleans up', async () => {
    await fs.writeFile(path.join(themesDir, 'forest-ui.json'), JSON.stringify(theme('forest-ui', { background: { image: 'forest-ui-0123abcd.png' } })));
    await fs.writeFile(path.join(themesDir, 'forest-ui-0123abcd.png'), PNG);
    await install(pack(theme('forest')));
    await runtime.deleteImportedTheme('forest');
    expect((await fs.readdir(themesDir)).sort()).toEqual(['forest-ui-0123abcd.png', 'forest-ui.json']);
  });

  it('deletes a hand-added theme whose file extension is in capitals', async () => {
    await fs.writeFile(path.join(themesDir, 'Forest.JSON'), JSON.stringify(theme('forest')));
    await runtime.deleteImportedTheme('forest');
    expect(await fs.readdir(themesDir)).toEqual([]);
  });

  it('keeps the installed theme whole when writing a replacement fails', async () => {
    await install(pack(theme('forest', { background: { image: 'a.png' } }), { 'a.png': PNG }));
    const before = (await fs.readdir(themesDir)).sort();
    const failing = { ...fs, rename: async (from, to) => (to.endsWith('forest.json') ? Promise.reject(new Error('disk full')) : fs.rename(from, to)) };
    const broken = createThemeRuntime({ fsPromises: failing, path, themesDir, maxThemeJsonBytes: 512 * 1024, logger: { warn: () => {} } });
    const other = Buffer.concat([PNG, Buffer.from([9])]);
    await expect(install(pack(theme('forest', { background: { image: 'b.png' } }), { 'b.png': other }), true, broken)).rejects.toThrow('disk full');
    expect((await fs.readdir(themesDir)).sort()).toEqual(before);
    expect((await runtime.readThemeBackgroundImage('forest')).bytes).toEqual(PNG);
  });

  it('rejects broken packages and writes nothing', async () => {
    const cases = [
      Buffer.from('not a zip'),
      pack(theme('a', { background: { image: 'missing.png' } })),
      pack(theme('b', { background: { image: 'page.png' } }), { 'page.png': Buffer.from('<html>') }),
      pack(theme('c', { background: { image: 'icon.svg' } }), { 'icon.svg': Buffer.from('<svg/>') }),
      pack(theme('d', { fontFiles: { ui: 'dir/body.woff2' } }), { 'dir/body.woff2': WOFF2 }),
      pack(theme('../escape')),
      pack({ metadata: { id: 'e' } }),
      writeStoredZip([{ name: 'one.json', data: Buffer.from(JSON.stringify(theme('f'))) }, { name: 'two.json', data: Buffer.from(JSON.stringify(theme('g'))) }]),
    ];
    for (const bytes of cases) expect(await errorCode(runtime.inspectThemePackage(bytes))).toBe('invalid');
    expect(await fs.readdir(themesDir)).toEqual([]);
  });

  it('restores an edited picture when the same package is installed again', async () => {
    const bytes = pack(theme('forest', { background: { image: 'a.png' } }), { 'a.png': PNG });
    const installed = await install(bytes);
    await fs.writeFile(path.join(themesDir, installed.background.image), Buffer.concat([PNG, PNG]));
    await install(bytes, true);
    expect((await runtime.readThemeBackgroundImage('forest')).bytes).toEqual(PNG);
  });

  it('exports a theme that installs back as the same theme', async () => {
    const installed = await install(pack(theme('forest', { background: { image: 'a.png', dim: 0.6 }, fontFiles: { ui: 'b.woff2' }, parts: { composer: { background: '#101010' } } }), { 'a.png': PNG, 'b.woff2': WOFF2 }));
    const exported = await runtime.exportThemePackage('forest');
    expect(exported.fileName).toBe('forest.octheme');
    expect(owned(openZipArchive(exported.bytes, { maxFileBytes: 1 << 20, maxTotalBytes: 1 << 22, maxEntries: 8 }).names, 'forest')).toEqual(['forest-background-<hash>.png', 'forest-ui-<hash>.woff2', 'forest.json']);

    await runtime.deleteImportedTheme('forest');
    expect(await fs.readdir(themesDir)).toEqual([]);
    const reinstalled = await install(exported.bytes);
    expect(reinstalled).toMatchObject({ background: { image: installed.background.image, dim: 0.6 }, fontFiles: installed.fontFiles, parts: { composer: { background: '#101010' } } });
  });

  it('exports a photo without the place it was taken and leaves the installed file alone', async () => {
    const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 11]), Buffer.from('Exif\0\0GPS', 'latin1')]);
    const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), exif, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
    await install(pack(theme('trip', { background: { image: 'a.jpg' } }), { 'a.jpg': photo }));
    expect((await runtime.exportThemePackage('trip')).bytes.includes('GPS')).toBe(false);
    expect((await runtime.readThemeBackgroundImage('trip')).bytes).toEqual(photo);
  });

  it('downloads packages only from the website over https and follows redirects only there', async () => {
    const requested = [];
    const fetchImpl = async (url) => {
      requested.push(url.href);
      if (url.pathname === '/moved') return new Response(null, { status: 302, headers: { location: 'https://evil.example/x.octheme' } });
      return new Response(PNG);
    };
    expect(await runtime.downloadThemePackage('https://openchamber.dev/themes/x.octheme', fetchImpl)).toEqual(PNG);
    const gallery = 'https://api.openchamber.dev/v1/gallery';
    const id = '3f2b8a52-6f0e-4c1b-9d57-0a4c2f7e9b11';
    for (const file of ['install', 'download']) {
      expect(await runtime.downloadThemePackage(`${gallery}/themes/${id}/${file}.octheme`, fetchImpl)).toEqual(PNG);
    }
    for (const url of [`${gallery}/handoff/${id}`, `${gallery}/themes/${id}/review`, `${gallery}/themes/${id}/../../handoff/${id}`, 'https://themes.openchamber.dev/x.octheme']) {
      expect(await errorCode(runtime.downloadThemePackage(url, fetchImpl))).toBe('source');
    }
    for (const url of ['http://openchamber.dev/x', 'https://openchamber.dev.evil.example/x', 'https://evilopenchamber.dev/x', 'https://openchamber.dev:8443/x', 'https://user@openchamber.dev/x', 'not a url']) {
      expect(await errorCode(runtime.downloadThemePackage(url, fetchImpl))).toBe('source');
    }
    expect(await errorCode(runtime.downloadThemePackage('https://openchamber.dev/moved', fetchImpl))).toBe('source');
    expect(requested).not.toContain('https://evil.example/x.octheme');
  });
});
