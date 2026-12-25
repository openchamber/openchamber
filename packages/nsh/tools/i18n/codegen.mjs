import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  CATALOGS_DIR, decode, encode, ENGINE_ENGLISH_FILE, LOCALES_DIR, localeFile, newestInput, PACKAGE_DIR, parameters, readReactCatalog,
} from './catalog.mjs';

const TYPES_FILE = path.join(PACKAGE_DIR, 'src/lib/i18n/catalog.generated.ts');
const STAMP_FILE = path.join(LOCALES_DIR, '.generated');

const mode = process.argv[2] ?? '--write';

const sameParameters = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

const urlName = (locale) => `catalog${locale.replace(/-/g, '').replace(/^./, (c) => c.toUpperCase())}`;

function typesSource(catalog) {
  const english = catalog.en;
  const lines = [];
  for (const key of Object.keys(english).sort()) {
    const required = parameters(english[key]);
    const optional = {};
    for (const dict of Object.values(catalog)) {
      for (const [name, type] of Object.entries(parameters(dict[key]))) {
        if (!(name in required)) optional[name] ??= type;
      }
    }
    const fields = [
      ...Object.entries(required).map(([name, type]) => `${name}: ${type === 'value' ? 'I18nValue' : 'number'}`),
      ...Object.entries(optional).map(([name, type]) => `${name}?: ${type === 'value' ? 'I18nValue' : 'number'}`),
    ];
    if (fields.length > 0) lines.push(`  ${JSON.stringify(key)}: { ${fields.join('; ')} };`);
  }
  return [
    ...Object.keys(catalog).filter((locale) => locale !== 'en').map((locale) => `import ${urlName(locale)} from "./catalogs/${locale}.json?url";`),
    'import type english from "./catalogs/en.json";',
    '',
    `export const LOCALES = ${JSON.stringify(Object.keys(catalog))} as const;`,
    '',
    'export type Locale = (typeof LOCALES)[number];',
    '',
    'export const CATALOG_URLS = {',
    ...Object.keys(catalog).filter((locale) => locale !== 'en').map((locale) => `  ${JSON.stringify(locale)}: ${urlName(locale)},`),
    '} satisfies Record<Exclude<Locale, "en">, string>;',
    '',
    'export type I18nKey = keyof typeof english;',
    '',
    'export type I18nValue = string | number | boolean | null | undefined;',
    '',
    'export interface I18nParameters {',
    ...lines,
    '}',
    '',
  ].join('\n');
}

function generated(catalog) {
  const files = new Map([[ENGINE_ENGLISH_FILE, '{}\n']]);
  for (const [locale, dict] of Object.entries(catalog)) {
    const out = {};
    for (const key of Object.keys(dict).sort()) out[key] = encode(dict[key]);
    files.set(localeFile(locale), `${JSON.stringify(out, null, 0)}\n`);
    // Shared UI reads one flat, unencoded React dictionary per locale.
    if (locale !== 'en') files.set(path.join(CATALOGS_DIR, `${locale}.dictionary.js`), `export const dict = ${JSON.stringify(dict)};\n`);
  }
  files.set(TYPES_FILE, typesSource(catalog));
  return files;
}

function write(catalog) {
  mkdirSync(LOCALES_DIR, { recursive: true });
  mkdirSync(CATALOGS_DIR, { recursive: true });
  const files = generated(catalog);
  for (const dir of [LOCALES_DIR, CATALOGS_DIR]) {
    for (const entry of readdirSync(dir)) {
      const file = path.join(dir, entry);
      if ((entry.endsWith('.json') || entry.endsWith('.dictionary.js')) && !files.has(file)) rmSync(file);
    }
  }
  for (const [file, content] of files) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== content) writeFileSync(file, content);
  }
  writeFileSync(STAMP_FILE, '');
}

function check(catalog) {
  const problems = [];
  const expectedFiles = new Set([ENGINE_ENGLISH_FILE, ...Object.keys(catalog).map(localeFile)]);
  for (const dir of [LOCALES_DIR, CATALOGS_DIR]) {
    for (const entry of existsSync(dir) ? readdirSync(dir) : []) {
      const file = path.join(dir, entry);
      if (entry.endsWith('.json') && !expectedFiles.has(file)) problems.push(`${path.relative(PACKAGE_DIR, file)}: no such locale in the React app`);
    }
  }
  for (const [locale, dict] of Object.entries(catalog)) {
    const file = localeFile(locale);
    if (!existsSync(file)) {
      problems.push(`${locale}: ${path.relative(PACKAGE_DIR, file)} is missing`);
      continue;
    }
    const nsh = JSON.parse(readFileSync(file, 'utf8'));
    for (const key of Object.keys(dict)) {
      if (!(key in nsh)) problems.push(`${locale}: ${key} is missing`);
    }
    for (const key of Object.keys(nsh)) {
      if (!(key in dict)) {
        problems.push(`${locale}: ${key} is not in the React catalog`);
        continue;
      }
      const react = dict[key];
      const reactParams = parameters(react);
      const nshParams = parameters(decode(nsh[key]));
      if (!sameParameters(reactParams, nshParams)) {
        problems.push(`${locale}: ${key} takes ${JSON.stringify(nshParams)}, React ${JSON.stringify(reactParams)}`);
      } else if (decode(nsh[key]) !== react) {
        problems.push(`${locale}: ${key} reads ${JSON.stringify(decode(nsh[key]))}, React ${JSON.stringify(react)}`);
      }
    }
  }
  const files = generated(catalog);
  for (const [file, source] of files) {
    if ((file.endsWith('.dictionary.js') || file === ENGINE_ENGLISH_FILE) && (!existsSync(file) || readFileSync(file, 'utf8') !== source)) {
      problems.push(`${path.relative(PACKAGE_DIR, file)} is out of date`);
    }
  }
  const types = files.get(TYPES_FILE);
  if (!existsSync(TYPES_FILE) || readFileSync(TYPES_FILE, 'utf8') !== types) {
    problems.push('src/lib/i18n/catalog.generated.ts is out of date');
  }
  return problems;
}

function stale() {
  if (!existsSync(STAMP_FILE) || !existsSync(TYPES_FILE)) return true;
  return newestInput() > statSync(STAMP_FILE).mtimeMs;
}

if (mode === '--if-stale' && !stale()) process.exit(0);

const catalog = await readReactCatalog();

if (mode === '--check') {
  const problems = check(catalog);
  const keys = Object.keys(catalog.en).length;
  if (problems.length > 0) {
    for (const problem of problems.slice(0, 50)) console.error(problem);
    if (problems.length > 50) console.error(`... and ${problems.length - 50} more`);
    console.error(`i18n: ${problems.length} difference(s) between the React catalog and the generated one`);
    process.exit(1);
  }
  console.log(`i18n: ${Object.keys(catalog).length} locales, ${keys} keys each, same as the React catalog`);
} else {
  write(catalog);
}
