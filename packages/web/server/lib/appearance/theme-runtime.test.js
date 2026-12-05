import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createThemeRuntime } from './theme-runtime.js';

const validTheme = (id = 'custom-theme') => ({
  metadata: {
    id,
    name: 'Custom Theme',
    variant: 'dark',
  },
  colors: {
    primary: {
      base: '#ffffff',
      foreground: '#000000',
    },
    surface: {
      background: '#000000',
      foreground: '#ffffff',
      muted: '#111111',
      mutedForeground: '#eeeeee',
      elevated: '#222222',
      elevatedForeground: '#dddddd',
      subtle: '#333333',
    },
    interactive: {
      border: '#444444',
      selection: '#555555',
      selectionForeground: '#ffffff',
      focusRing: '#666666',
      hover: '#777777',
    },
    status: {
      error: '#ff0000',
      errorForeground: '#ffffff',
      errorBackground: '#330000',
      errorBorder: '#660000',
      warning: '#ffaa00',
      warningForeground: '#000000',
      warningBackground: '#332200',
      warningBorder: '#664400',
      success: '#00ff00',
      successForeground: '#000000',
      successBackground: '#003300',
      successBorder: '#006600',
      info: '#0000ff',
      infoForeground: '#ffffff',
      infoBackground: '#000033',
      infoBorder: '#000066',
    },
    syntax: {
      base: {
        background: '#000000',
        foreground: '#ffffff',
        keyword: '#ff00ff',
        string: '#00ff00',
        number: '#ffaa00',
        function: '#00ffff',
        variable: '#ffffff',
        type: '#ffff00',
        comment: '#888888',
        operator: '#ffffff',
      },
      highlights: {
        diffAdded: '#003300',
        diffRemoved: '#330000',
        lineNumber: '#888888',
      },
    },
  },
});

const fileEntry = (name, type = 'file') => ({
  name,
  isFile: () => type === 'file',
  isDirectory: () => type === 'directory',
  isSymbolicLink: () => type === 'symlink',
});

const createTestRuntime = ({ entries, files, stats }) => createThemeRuntime({
  fsPromises: {
    readdir: async () => entries,
    stat: async (filePath) => stats[filePath],
    readFile: async (filePath) => files[filePath],
  },
  path: { join: (...parts) => parts.join('/') },
  themesDir: '/themes',
  maxThemeJsonBytes: 512 * 1024,
  logger: { warn: () => {} },
});

describe('theme runtime', () => {
  it('imports a theme under its original ID and filename, and rolls back a background on a failed publication', async () => {
    const themesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'theme-sync-import-'));
    const target = path.join(themesDir, 'different-name.json');
    const original = { ...validTheme('stable'), background: { image: 'original.png' } };
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    let fail = false;
    const runtime = createThemeRuntime({
      fsPromises: { ...fs, rename: async (from, to) => {
        if (fail && to === target) throw new Error('injected rename failure');
        await fs.rename(from, to);
      } },
      path, themesDir, maxThemeJsonBytes: 512_000, logger: { warn() {} },
    });
    try {
      await fs.writeFile(target, JSON.stringify(original));
      await fs.writeFile(path.join(themesDir, 'original.png'), png);
      const document = { ...original, background: { image: 'updated.png' } };
      const change = () => ({ result: 'applied', document, background: { name: 'updated.png', image: png } });
      await expect(runtime.importTheme('stable', () => ({ result: 'applied', document }))).rejects.toMatchObject({ code: 'pending-background' });
      expect(JSON.parse(await fs.readFile(target, 'utf8'))).toEqual(original);
      fail = true;
      await expect(runtime.importTheme('stable', change)).rejects.toThrow('injected rename failure');
      expect(await fs.readdir(themesDir)).toEqual(['different-name.json', 'original.png']);
      expect(JSON.parse(await fs.readFile(target, 'utf8'))).toEqual(original);
      fail = false;
      expect(await runtime.importTheme('stable', change)).toBe('applied');
      expect(JSON.parse(await fs.readFile(target, 'utf8'))).toEqual(document);
      expect((await runtime.readThemeBackgroundImage('stable')).bytes).toEqual(png);
    } finally {
      await fs.rm(themesDir, { recursive: true, force: true });
    }
  });

  it('reuses a background another theme shares when the bytes match, and refuses different bytes', async () => {
    const themesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'theme-sync-shared-'));
    const runtime = createThemeRuntime({ fsPromises: fs, path, themesDir, maxThemeJsonBytes: 512_000, logger: { warn() {} } });
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const other = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
    const theme = (id) => ({ ...validTheme(id), background: { image: 'shared.png' } });
    const change = (id, image) => () => ({ result: 'applied', document: theme(id), background: { name: 'shared.png', image } });
    try {
      expect(await runtime.importTheme('first', change('first', png))).toBe('applied');
      await expect(runtime.importTheme('second', change('second', other))).rejects.toMatchObject({ code: 'conflict' });
      expect(await runtime.importTheme('second', change('second', png))).toBe('applied');
      expect((await runtime.readThemeBackgroundImage('second')).bytes).toEqual(png);
      await expect(runtime.importTheme('second', change('second', other))).rejects.toMatchObject({ code: 'conflict' });
      await expect(runtime.importTheme('second', () => ({ result: 'applied', background: { name: 'shared.png', image: null } })))
        .rejects.toMatchObject({ code: 'conflict' });
      expect((await runtime.readThemeBackgroundImage('first')).bytes).toEqual(png);
    } finally {
      await fs.rm(themesDir, { recursive: true, force: true });
    }
  });

  describe('readCustomThemesFromDisk', () => {
    it('loads compact authored roles without requiring derived colors', async () => {
      const theme = validTheme('compact');
      theme.colors.primary = { base: '#ffffff' };
      theme.colors.interactive = { border: '#444444' };
      theme.colors.status = { error: '#ff0000', warning: '#ffaa00', success: '#00ff00', info: '#0000ff' };
      delete theme.colors.syntax.highlights;
      delete theme.colors.syntax.base.background;
      delete theme.colors.syntax.base.foreground;
      const runtime = createTestRuntime({
        entries: [fileEntry('compact.json'), fileEntry('bad.json')],
        files: { '/themes/compact.json': JSON.stringify(theme), '/themes/bad.json': '{broken' },
        stats: { '/themes/compact.json': { isFile: () => true, size: 1024 }, '/themes/bad.json': { isFile: () => true, size: 10 } },
      });
      expect((await runtime.readCustomThemesFromDisk()).map((item) => item.metadata.id)).toEqual(['compact']);
    });
    it('loads valid theme files', async () => {
      const runtime = createTestRuntime({
        entries: [fileEntry('direct.json')],
        files: { '/themes/direct.json': JSON.stringify(validTheme('direct-theme')) },
        stats: { '/themes/direct.json': { isFile: () => true, size: 1024 } },
      });

      const themes = await runtime.readCustomThemesFromDisk();

      expect(themes.map((theme) => theme.metadata.id)).toEqual(['direct-theme']);
    });

    it('loads JSON themes whose directory entry is a symbolic link', async () => {
      const runtime = createTestRuntime({
        entries: [fileEntry('linked.json', 'symlink')],
        files: { '/themes/linked.json': JSON.stringify(validTheme('linked-theme')) },
        stats: { '/themes/linked.json': { isFile: () => true, size: 1024 } },
      });

      const themes = await runtime.readCustomThemesFromDisk();

      expect(themes.map((theme) => theme.metadata.id)).toEqual(['linked-theme']);
    });

    it('keeps the last valid version of a theme file while it is broken, and drops it once the file is gone', async () => {
      const valid = validTheme('editing');
      const entries = [fileEntry('editing.json')];
      const files = { '/themes/editing.json': JSON.stringify(valid) };
      const stats = { '/themes/editing.json': { isFile: () => true, size: 1024 } };
      const runtime = createTestRuntime({ entries, files, stats });
      expect((await runtime.readCustomThemesFromDisk()).map((theme) => theme.metadata.id)).toEqual(['editing']);

      files['/themes/editing.json'] = '{"metadata": {';
      expect(await runtime.readCustomThemesFromDisk()).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ id: 'editing' }) })]);

      files['/themes/editing.json'] = JSON.stringify({ ...valid, metadata: { ...valid.metadata, name: 'Edited' } });
      expect((await runtime.readCustomThemesFromDisk()).map((theme) => theme.metadata.name)).toEqual(['Edited']);

      entries.length = 0;
      expect(await runtime.readCustomThemesFromDisk()).toEqual([]);
      entries.push(fileEntry('editing.json'));
      files['/themes/editing.json'] = '{broken';
      expect(await runtime.readCustomThemesFromDisk()).toEqual([]);
    });

    it('skips JSON directories after stat resolution', async () => {
      const runtime = createTestRuntime({
        entries: [fileEntry('directory.json', 'directory')],
        files: { '/themes/directory.json': JSON.stringify(validTheme('directory-theme')) },
        stats: { '/themes/directory.json': { isFile: () => false, size: 1024 } },
      });

      const themes = await runtime.readCustomThemesFromDisk();

      expect(themes).toEqual([]);
    });
  });

  describe('background images', () => {
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    let themesDir;
    let runtime;
    const writeTheme = (id, backgroundImage, extra = {}) => fs.writeFile(
      path.join(themesDir, `${id}.json`),
      JSON.stringify({ ...validTheme(id), background: { image: backgroundImage, dim: 0.5 }, ...extra }),
    );

    beforeEach(async () => {
      themesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-theme-bg-'));
      runtime = createThemeRuntime({ fsPromises: fs, path, themesDir, maxThemeJsonBytes: 512 * 1024, logger: { warn: () => {} } });
    });

    afterEach(async () => {
      await fs.rm(themesDir, { recursive: true, force: true });
    });

    it('serves the image a theme names and lists a revision that follows the file', async () => {
      await writeTheme('forest', 'forest.png');
      await fs.writeFile(path.join(themesDir, 'forest.png'), PNG);
      const [listed] = await runtime.readCustomThemesFromDisk();
      expect(listed.backgroundImageRevision).toMatch(/^forest\.png-12-\d+$/);
      expect(await runtime.readThemeBackgroundImage('forest')).toEqual({ bytes: PNG, type: 'image/png', revision: listed.backgroundImageRevision });

      await fs.writeFile(path.join(themesDir, 'forest.png'), Buffer.concat([PNG, PNG]));
      const [changed] = await runtime.readCustomThemesFromDisk();
      expect(changed.backgroundImageRevision).not.toBe(listed.backgroundImageRevision);
    });

    it('serves nothing for a missing, linked, outside, mistyped or disguised image, and ignores an authored revision', async () => {
      const outside = path.join(os.tmpdir(), `oc-theme-outside-${process.pid}.png`);
      await fs.writeFile(outside, PNG);
      try {
        await writeTheme('missing', 'missing.png', { backgroundImageRevision: 'forged' });
        await writeTheme('linked', 'linked.png');
        await fs.symlink(outside, path.join(themesDir, 'linked.png'));
        await writeTheme('escape', `../${path.basename(outside)}`);
        await writeTheme('svg', 'icon.svg');
        await fs.writeFile(path.join(themesDir, 'icon.svg'), '<svg/>');
        await writeTheme('disguised', 'page.png');
        await fs.writeFile(path.join(themesDir, 'page.png'), '<html>');

        const listed = await runtime.readCustomThemesFromDisk();
        const revisions = Object.fromEntries(listed.map((theme) => [theme.metadata.id, theme.backgroundImageRevision]));
        expect(revisions).toEqual({ missing: undefined, linked: undefined, escape: undefined, svg: undefined, disguised: expect.any(String) });
        for (const id of ['missing', 'linked', 'escape', 'svg', 'disguised', 'unknown']) {
          expect(await runtime.readThemeBackgroundImage(id)).toBeNull();
        }
      } finally {
        await fs.rm(outside, { force: true });
      }
    });

    it('serves the font files a theme names per slot and nothing for other slots or files', async () => {
      const WOFF2 = Buffer.concat([Buffer.from('wOF2', 'latin1'), Buffer.alloc(12)]);
      const TTF = Buffer.from([0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0]);
      await writeTheme('typed', undefined, { fontFiles: { ui: 'body.woff2', code: 'mono.ttf' } });
      await fs.writeFile(path.join(themesDir, 'body.woff2'), WOFF2);
      await fs.writeFile(path.join(themesDir, 'mono.ttf'), TTF);
      await writeTheme('fake', undefined, { fontFiles: { ui: 'page.woff2', code: '../mono.ttf' }, fontFileRevisions: { ui: 'forged' } });
      await fs.writeFile(path.join(themesDir, 'page.woff2'), '<html>');

      const listed = Object.fromEntries((await runtime.readCustomThemesFromDisk()).map((theme) => [theme.metadata.id, theme.fontFileRevisions]));
      expect(listed.typed).toEqual({ ui: expect.stringMatching(/^body\.woff2-16-\d+$/), code: expect.stringMatching(/^mono\.ttf-8-\d+$/) });
      expect(listed.fake).toEqual({ ui: expect.any(String) });

      expect(await runtime.readThemeFont('typed', 'ui')).toEqual({ bytes: WOFF2, type: 'font/woff2', revision: listed.typed.ui });
      expect(await runtime.readThemeFont('typed', 'code')).toEqual({ bytes: TTF, type: 'font/ttf', revision: listed.typed.code });
      expect(await runtime.readThemeFont('fake', 'ui')).toBeNull();
      expect(await runtime.readThemeFont('fake', 'code')).toBeNull();
      expect(await runtime.readThemeFont('unknown', 'ui')).toBeNull();
    });
  });
});
