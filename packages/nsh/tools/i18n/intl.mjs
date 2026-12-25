import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PACKAGE_DIR, REPO_DIR } from './catalog.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT = path.join(PACKAGE_DIR, 'src/lib/i18n/intl/data.generated.ts');

const hour12Variants = (skeleton) => (
  'hour' in skeleton || 'timeStyle' in skeleton
    ? [skeleton, { ...skeleton, hour12: true }, { ...skeleton, hour12: false }]
    : [skeleton]
);

const BASE_SKELETONS = [
  { year: 'numeric', month: 'numeric', day: 'numeric' },
  { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' },
  { hour: 'numeric', minute: 'numeric', second: 'numeric' },
  { year: 'numeric', month: 'short', day: 'numeric' },
  { year: 'numeric', month: 'short' },
  { year: 'numeric', month: 'long' },
  { month: 'short', day: 'numeric' },
  { month: 'long', day: 'numeric' },
  { month: 'short' },
  { weekday: 'short' },
  { hour: 'numeric' },
  { hour: 'numeric', minute: '2-digit' },
  { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  { hour: '2-digit', minute: '2-digit' },
  { hour: '2-digit', minute: '2-digit', second: '2-digit' },
  { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
  { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' },
  { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  { weekday: 'short', hour: 'numeric', minute: '2-digit' },
  { weekday: 'short', hour: '2-digit', minute: '2-digit' },
  { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' },
  { dateStyle: 'medium' },
  { timeStyle: 'short' },
  { dateStyle: 'medium', timeStyle: 'short' },
];

export const DATE_SKELETONS = BASE_SKELETONS.flatMap(hour12Variants);
export const RANGE_SKELETONS = [{ year: 'numeric', month: 'short', day: 'numeric' }];
export const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'millisecond', 'second', 'minute', 'hour', 'day', 'week'];
export const CURRENCIES = ['USD'];
export const LANGUAGES = ('en-US en-GB pt-BR en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue fil').split(' ');
export const RELATIVE_UNITS = ['second', 'minute', 'hour', 'day', 'week', 'month', 'quarter', 'year'];

async function localeTags() {
  const runtime = await import(pathToFileURL(path.join(REPO_DIR, 'packages/ui/src/lib/i18n/runtime.ts')).href);
  const source = readFileSync(path.join(REPO_DIR, 'packages/ui/src/lib/i18n/intl.ts'), 'utf8');
  const intlTags = [...source.matchAll(/^\s+(?:'[^']+'|[\w]+): '([^']+)',$/gm)].map((match) => match[1]);
  if (intlTags.length !== runtime.LOCALES.length) throw new Error(`read ${intlTags.length} tags from packages/ui intl.ts, expected ${runtime.LOCALES.length}`);
  return [...new Set(['en-US', ...intlTags, ...runtime.LOCALES])];
}

export function electronBinary() {
  const override = process.env.OPENCHAMBER_ELECTRON;
  if (override) return override;
  const app = path.join(REPO_DIR, 'packages/electron/node_modules/electron/dist');
  const mac = path.join(app, 'Electron.app/Contents/MacOS/Electron');
  if (existsSync(mac)) return mac;
  const other = path.join(app, process.platform === 'win32' ? 'electron.exe' : 'electron');
  if (existsSync(other)) return other;
  throw new Error('no Electron: run `bun install` at the repository root or set OPENCHAMBER_ELECTRON');
}

export function runInElectron(script, args, env = {}) {
  return execFileSync(electronBinary(), [script, ...args], {
    env: { ...process.env, ...env, ELECTRON_RUN_AS_NODE: '1' },
    maxBuffer: 256 * 1024 * 1024,
    encoding: 'utf8',
  });
}

async function source() {
  const input = { DATE_SKELETONS, RANGE_SKELETONS, LOCALE_TAGS: await localeTags(), UNITS, CURRENCIES, RELATIVE_UNITS, LANGUAGES };
  const read = JSON.parse(runInElectron(path.join(here, 'intl-extract.cjs'), [JSON.stringify(input)]));
  const tables = Object.fromEntries(Object.entries(read.tables).map(([name, table]) => [name, JSON.stringify(table)]));
  const data = JSON.stringify({ ...read, tables });
  return [
    'import type { IntlData } from "./data";',
    '',
    `export const INTL_DATA: IntlData = ${data};`,
    '',
  ].join('\n');
}

if (import.meta.main) {
  const text = await source();
  if (process.argv[2] === '--check') {
    if (!existsSync(OUTPUT) || readFileSync(OUTPUT, 'utf8') !== text) {
      console.error('intl: src/lib/i18n/intl/data.generated.ts differs from what Electron formats now; run bun tools/i18n/intl.mjs');
      process.exit(1);
    }
    console.log('intl: the formatting tables match Electron');
  } else {
    writeFileSync(OUTPUT, text);
    console.log(`intl: wrote ${path.relative(PACKAGE_DIR, OUTPUT)} (${Math.round(text.length / 1024)} KB)`);
  }
}
