import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import lintConfig from '../../../oxlint.config.ts';
import antiSlopConfig from '../../../oxlint.anti-slop.config.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

test('server TypeScript lint rejects unsafe syntax and undocumented suppression', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-lint-'));
  const file = path.join(root, 'packages/web/server/lib/example.ts');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const config = path.join(root, 'oxlint.json');
    fs.writeFileSync(config, JSON.stringify({
      ...lintConfig,
      jsPlugins: lintConfig.jsPlugins.map((plugin) => ({ ...plugin, specifier: path.resolve(repoRoot, plugin.specifier) })),
    }));
    fs.writeFileSync(file, `
      export const value: any = 1;
      export const required = value!;
      // @ts-ignore
      export const ignored = value;
      // @ts-expect-error
      export const expected = value;
      export { value as other } from './other.ts';
      export type { Input } from './input';
      export const lazy = () => import('./lazy.ts');
      export type Imported = import('./types').Value;
    `);
    const run = () => spawnSync(path.join(repoRoot, 'node_modules/.bin/oxlint'), [
      '-c', config, '-f', 'json', file,
    ], { cwd: root, encoding: 'utf8' });
    const invalid = run();
    expect(invalid.status, invalid.stderr).not.toBe(0);
    const diagnostics = JSON.parse(invalid.stdout).diagnostics;
    expect(diagnostics.filter(({ code }) => code === 'typescript(no-explicit-any)')).toHaveLength(1);
    expect(diagnostics.filter(({ code }) => code === 'typescript(no-non-null-assertion)')).toHaveLength(1);
    expect(diagnostics.filter(({ code }) => code === 'typescript(ban-ts-comment)')).toHaveLength(2);
    expect(diagnostics.filter(({ code }) => code === 'openchamber(server-js-specifiers)')).toHaveLength(4);
    fs.writeFileSync(file, `
      // @ts-expect-error: Deliberately checks the invalid boundary contract.
      export const expected: number = 'invalid';
      // @ts-ignore: Upstream platform types omit this supported runtime property.
      export const ignored: number = 'invalid';
      export { value as other } from './other.js';
      export type { Input } from './input.js';
      export const lazy = () => import('./lazy.js');
      export type Imported = import('./types.js').Value;
    `);
    const documented = run();
    expect(documented.status, documented.stdout + documented.stderr).toBe(0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('external input type guards are allowed while unparsed helpers and redundant typeof checks fail', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-guard-lint-'));
  const file = path.join(root, 'packages/web/server/lib/example.ts');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const config = path.join(root, 'oxlint.json');
    fs.writeFileSync(config, JSON.stringify({
      ...antiSlopConfig,
      jsPlugins: antiSlopConfig.jsPlugins.map((plugin) => ({ ...plugin, specifier: path.resolve(repoRoot, plugin.specifier) })),
    }));
    const run = () => spawnSync(path.join(repoRoot, 'node_modules/.bin/oxlint'), [
      '-c', config, '-f', 'json', file,
    ], { cwd: root, encoding: 'utf8' });
    fs.writeFileSync(file, `
      export interface Input { id: string }
      export function isInput(value: unknown): value is Input {
        return value !== null && typeof value === 'object' && 'id' in value && typeof value.id === 'string';
      }
    `);
    const guard = run();
    expect(guard.status, guard.stdout + guard.stderr).toBe(0);
    fs.appendFileSync(file, `
      export function unparsed(value: unknown): boolean { return typeof value === 'string'; }
      export function redundant(value: string): boolean { return typeof value === 'string'; }
    `);
    const invalid = run();
    expect(invalid.status).not.toBe(0);
    const diagnostics = JSON.parse(invalid.stdout).diagnostics;
    expect(diagnostics.filter(({ code }) => code === 'anti-slop(no-unknown-parameters)')).toHaveLength(1);
    expect(diagnostics.filter(({ code }) => code === 'anti-slop(no-runtime-typeof)')).toHaveLength(2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('only exported single-unknown nullable parsers in the shared server folder admit boundary checks', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-parser-lint-'));
  try {
    const config = path.join(root, 'oxlint.json');
    fs.writeFileSync(config, JSON.stringify({
      ...antiSlopConfig,
      jsPlugins: antiSlopConfig.jsPlugins.map((plugin) => ({ ...plugin, specifier: path.resolve(repoRoot, plugin.specifier) })),
    }));
    const sources = new Map();
    const add = (folder, source) => {
      const file = `${folder}/parser-${sources.size}.ts`;
      sources.set(file, source);
      return file;
    };
    const shared = 'packages/web/server/lib/shared';
    const accepted = [
      'export function parse(value: unknown): string | null',
      'export const parse = (value: unknown): string | null =>',
      'export const parse = function(value: unknown): string | null',
      'export default function(value: unknown): string | null',
    ].map((declaration) => add(shared, `${declaration} { return typeof value === 'string' ? value : null; }`));
    const rejected = [
      'function parse(value: unknown): string | null',
      'export function parse(value: unknown): string',
      'export function parse(value: unknown): boolean',
      'export function parse(value: unknown)',
      'export function parse(value: unknown, other: string): string | null',
      'export function parse(...value: unknown[]): string | null',
      'export function parse(value: unknown = null): string | null',
      'export function parse(value: unknown): unknown | null',
      'export function parse(value: unknown): any | null',
    ].map((declaration) => ({ declaration, file: add(shared, `${declaration} { return typeof value === 'string' ? value : null; }`) }));
    const typed = add(shared, `export function parse(value: string): string | null {
      return typeof value === 'string' ? value : null;
    }`);
    const nested = add(shared, `export function parse(value: unknown): string | null {
      const nested = () => typeof value === 'string';
      return nested() ? '' : null;
    }`);
    const elsewhere = [
      'packages/web/server/lib/other',
      'packages/web/server/lib/shared-other',
      'packages/web/bin',
      'packages/ui/src',
    ].map((folder) => add(folder, `export function parse(value: unknown): string | null {
        return typeof value === 'string' ? value : null;
      }`));

    for (const [file, source] of sources) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), source);
    }
    const result = spawnSync(path.join(repoRoot, 'node_modules/.bin/oxlint'), [
      '-c', config, '-f', 'json', ...sources.keys(),
    ], { cwd: root, encoding: 'utf8' });
    expect(result.stderr).toBe('');
    const output = JSON.parse(result.stdout);
    expect(output.number_of_files).toBe(sources.size);
    const codesOf = (file) => output.diagnostics
      .filter(({ filename }) => path.resolve(root, filename) === path.join(root, file))
      .map(({ code }) => code);

    for (const file of accepted) expect(codesOf(file), sources.get(file)).toEqual([]);
    for (const { declaration, file } of rejected) {
      expect(codesOf(file), declaration).toContain('anti-slop(no-runtime-typeof)');
      if (!declaration.includes('unknown[]')) expect(codesOf(file), declaration).toContain('anti-slop(no-unknown-parameters)');
    }
    expect(codesOf(typed)).toContain('anti-slop(no-runtime-typeof)');
    expect(codesOf(nested)).toContain('anti-slop(no-runtime-typeof)');
    for (const file of elsewhere) {
      expect(codesOf(file), file).toContain('anti-slop(no-unknown-parameters)');
      expect(codesOf(file), file).toContain('anti-slop(no-runtime-typeof)');
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
