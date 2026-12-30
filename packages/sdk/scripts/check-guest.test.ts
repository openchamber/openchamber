import { afterAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { JsonValue } from '../src/index.ts';

const script = resolve(import.meta.dir, 'check-guest.ts');
const made: string[] = [];
afterAll(() => Promise.all(made.map((path) => rm(path, { recursive: true, force: true }))));

const packageWith = async (contributes: JsonValue, files: Record<string, string>): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'guest-check-'));
  made.push(root);
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', openchamber: { apiVersion: 1, contributes } }));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
};

const check = (root: string) => {
  const run = Bun.spawnSync(['bun', script, root]);
  return { code: run.exitCode, text: `${run.stdout}${run.stderr}` };
};

const panel = { id: 'x', name: 'X', icon: 'window', entry: 'panel/index.html' };
const page = '<script src="./main.js"></script>';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');

describe('openchamber-guest-check', () => {
  test('passes a built package', async () => {
    expect(check(await packageWith({ panel }, { 'panel/index.html': page, 'panel/main.js': '' })).code).toBe(0);
  });

  test('names a manifest the host would refuse', async () => {
    const result = check(await packageWith({ panel: { ...panel, id: 'Bad Id' } }, {}));
    expect(result.code).toBe(1);
    expect(result.text).toContain('package.json');
  });

  test('names a page that is not built', async () => {
    const result = check(await packageWith({ panel }, { 'panel/index.html': page }));
    expect(result.code).toBe(1);
    expect(result.text).toContain('main.js');
  });

  test('does not take a file pattern or a text for a page', async () => {
    const fileEditors = [{ id: 'web', title: 'Edits page.html', match: ['*.html'], entry: 'editor/index.html' }];
    const result = check(await packageWith({ panel, fileEditors }, { 'panel/index.html': page, 'panel/main.js': '', 'editor/index.html': '' }));
    expect(result).toMatchObject({ code: 0 });
  });

  test('checks icon pack assets relative to the JSON file without a panel entry', async () => {
    const root = await packageWith({ panel: { id: 'x', name: 'X', icon: 'window' }, iconPacks: ['mono/icons.json'] }, {
      'mono/icons.json': JSON.stringify({ id: 'mono', name: 'Mono', icons: { cat: 'cat.png' }, tint: true, details: { cat: 'eyes.png' } }),
      'mono/cat.png': PNG,
    });
    expect(check(root).text).toContain('eyes.png');
    await writeFile(join(root, 'mono/eyes.png'), 'detail');
    expect(check(root).text).toContain('mono/eyes.png must be a PNG');
    await writeFile(join(root, 'mono/eyes.png'), PNG);
    expect(check(root).code).toBe(0);
  });

  test('the manifest folder counts toward the machine image path limits', async () => {
    const deep = `${'a/'.repeat(16)}cat.png`;
    const long = `${'x'.repeat(247)}/${'y'.repeat(247)}.png`;
    const root = await packageWith({ panel: { id: 'x', name: 'X', icon: 'window' }, iconPacks: ['mono/icons.json'] }, {
      'mono/icons.json': JSON.stringify({ id: 'mono', name: 'Mono', icons: { cat: deep }, details: { cat: long }, tint: true }),
      [`mono/${deep}`]: 'image',
      [`mono/${long}`]: 'detail',
    });
    const result = check(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain(`mono/${deep} exceeds`);
    expect(result.text).toContain(`mono/${long} exceeds`);
  });

  test('names a provider logo the install would refuse', async () => {
    const logoPanel = { id: 'x', name: 'X', icon: 'window' };
    const missing = check(await packageWith({ panel: logoPanel, providerLogos: { acme: 'acme.svg' } }, {}));
    expect(missing.code).toBe(1);
    expect(missing.text).toContain('acme.svg is missing');

    const tooLarge = check(await packageWith({ panel: logoPanel, providerLogos: { acme: 'acme.png' } }, { 'acme.png': 'x'.repeat(1024 * 1024 + 1) }));
    expect(tooLarge.code).toBe(1);
    expect(tooLarge.text).toContain('acme.png must be');

    expect(check(await packageWith({ panel: logoPanel, providerLogos: { acme: 'acme.svg' } }, { 'acme.svg': '<svg/>' })).code).toBe(0);

    const alias = check(await packageWith({ panel: logoPanel, providerLogos: { acme: 'gone.svg', 'acme-cloud': 'gone.svg' } }, {}));
    expect(alias.text.split('gone.svg is missing').length - 1).toBe(1);
  });

  test('names a service that was not bundled', async () => {
    const service = { entry: 'service/main.js', runtime: 'host' };
    const result = check(await packageWith({ panel: { id: 'x', name: 'X', icon: 'window' }, service, background: { entry: 'b.html' } }, {
      'b.html': '<p>x</p>',
      'service/main.js': "import { createServiceHost } from '@openchamber/sdk';",
    }));
    expect(result.code).toBe(1);
    expect(result.text).toContain('--node');
  });
});
