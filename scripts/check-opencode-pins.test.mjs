import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import { checkOpencodePins, readOpencodePins } from './check-opencode-pins.mjs';

describe('bundled OpenCode pins', () => {
  test('the shared server, active clients and Bun overrides agree', () => {
    const pins = readOpencodePins();
    const result = checkOpencodePins(pins);
    if (!result.ok) {
      throw new Error(
        `OpenCode pins failed (${result.reason}): ${JSON.stringify(pins)}`,
      );
    }
  });

  test('reports a version that drifted', () => {
    expect(checkOpencodePins({ workspaceClient: '2.3.0', desktopServer: '2.3.2' }))
      .toMatchObject({ ok: false, reason: 'mismatch' });
  });

  test('detects individual client, build and override drift', () => {
    for (const [file, section, name] of [
      ['packages/vscode/package.json', 'dependencies', '@opencode/client'],
      ['packages/host-shared/package.json', 'dependencies', '@opencode/client'],
      ['packages/ui/package.json', 'dependencies', '@opencode/schema'],
      ['packages/electron/package.json', 'devDependencies', '@opencode/plugin'],
      ['package.json', 'overrides', '@opencode/server'],
    ]) {
      const pins = readOpencodePins(new URL('../', import.meta.url), (root, relative) => {
        const manifest = JSON.parse(fs.readFileSync(new URL(relative, root), 'utf8'));
        if (relative === file) manifest[section][name] = '0.0.0';
        return manifest;
      });
      expect(checkOpencodePins(pins), file).toMatchObject({ ok: false, reason: 'mismatch' });
    }
  });

  test('reports a pin it could not read', () => {
    expect(checkOpencodePins({ workspaceClient: '2.3.0', desktopServer: '2.3.0', hostClient: null }))
      .toMatchObject({ ok: false, reason: 'missing', missing: ['hostClient'] });
  });

  test('matching ranges do not pin the bundled server', () => {
    expect(checkOpencodePins({ workspaceClient: '^2.3.0', desktopServer: '^2.3.0' }))
      .toMatchObject({ ok: false, reason: 'not-exact' });
  });
});
