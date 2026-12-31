#!/usr/bin/env node
// Blood and desktop share Electron's server. The legacy web workspace may
// still be present on disk, but it does not supply a server to either runtime.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const readManifest = (root, relativePath) => JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));

export const readOpencodePins = (root = ROOT, readJson = readManifest) => {
  const rootPackage = readJson(root, 'package.json');
  const electron = readJson(root, 'packages/electron/package.json').devDependencies;
  const ui = readJson(root, 'packages/ui/package.json').dependencies;
  const pins = {
    workspaceClient: rootPackage.dependencies?.['@opencode/client'] ?? null,
    workspaceSchema: rootPackage.dependencies?.['@opencode/schema'] ?? null,
    desktopServer: electron?.['@opencode/server'] ?? null,
    desktopPlugin: electron?.['@opencode/plugin'] ?? null,
    desktopSchema: electron?.['@opencode/schema'] ?? null,
    desktopUtil: electron?.['@opencode/util'] ?? null,
    uiClient: ui?.['@opencode/client'] ?? null,
    uiSchema: ui?.['@opencode/schema'] ?? null,
    hostClient: readJson(root, 'packages/host-shared/package.json').dependencies?.['@opencode/client'] ?? null,
    vscodeClient: readJson(root, 'packages/vscode/package.json').dependencies?.['@opencode/client'] ?? null,
  };
  for (const name of ['client', 'schema', 'plugin', 'server', 'util']) {
    pins[`overrides.@opencode/${name}`] = rootPackage.overrides?.[`@opencode/${name}`] ?? null;
  }
  return pins;
};

export const checkOpencodePins = (pins) => {
  const names = [...new Set(['workspaceClient', 'desktopServer', ...Object.keys(pins)])];
  const missing = names.filter((name) => !pins[name]);
  if (missing.length > 0) {
    return { ok: false, reason: 'missing', missing, pins };
  }
  const versions = new Set(names.map((name) => pins[name]));
  if (versions.size > 1) {
    return { ok: false, reason: 'mismatch', pins };
  }
  if (typeof pins.desktopServer !== 'string' || !/^\d+\.\d+\.\d+$/.test(pins.desktopServer)) {
    return { ok: false, reason: 'not-exact', pins };
  }
  return { ok: true, pins };
};

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const result = checkOpencodePins(readOpencodePins());
  if (result.ok) {
    console.log(`OpenCode pins agree on ${result.pins.workspaceClient}`);
  } else {
    console.error('OpenCode pins disagree:', JSON.stringify(result.pins, null, 2));
    console.error('Use the exact Electron @opencode/server version in root dependencies and overrides, UI, host-shared and VS Code.');
    process.exit(1);
  }
}
