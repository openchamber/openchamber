import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_DIR = path.resolve(here, '../..');
export const REPO_DIR = path.resolve(PACKAGE_DIR, '../..');
export const MESSAGES_DIR = path.join(REPO_DIR, 'packages/ui/src/lib/i18n/messages');
export const RUNTIME_FILE = path.join(REPO_DIR, 'packages/ui/src/lib/i18n/runtime.ts');
export const LOCALES_DIR = path.join(PACKAGE_DIR, 'locales');
export const CATALOGS_DIR = path.join(PACKAGE_DIR, 'src/lib/i18n/catalogs');

const ICU_ARGUMENT = /^\s*([A-Za-z_]\w*)\s*,\s*(plural|selectordinal|select)\s*,/;
const SIMPLE_NAME = /^[A-Za-z_]\w*$/;

export function scan(text) {
  const parts = [];
  let index = 0;
  let literal = '';
  while (index < text.length) {
    const char = text[index];
    if (char !== '{') {
      literal += char;
      index += 1;
      continue;
    }
    let depth = 0;
    let end = index;
    for (; end < text.length; end += 1) {
      if (text[end] === '{') depth += 1;
      else if (text[end] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    if (end >= text.length) {
      literal += text.slice(index);
      break;
    }
    const body = text.slice(index + 1, end);
    const icu = body.match(ICU_ARGUMENT);
    if (literal) parts.push({ kind: 'text', text: literal });
    literal = '';
    if (icu) parts.push({ kind: 'icu', name: icu[1], type: icu[2], text: text.slice(index, end + 1) });
    else if (SIMPLE_NAME.test(body.trim()) && !body.includes('{')) parts.push({ kind: 'param', name: body.trim(), text: text.slice(index, end + 1) });
    else parts.push({ kind: 'text', text: text.slice(index, end + 1) });
    index = end + 1;
  }
  if (literal) parts.push({ kind: 'text', text: literal });
  return parts;
}

export function parameters(text) {
  const params = {};
  for (const part of scan(text)) {
    if (part.kind === 'param') params[part.name] ??= 'value';
    if (part.kind === 'icu') params[part.name] = part.type;
  }
  return params;
}

export function encode(text) {
  return scan(text).map((part) => (part.kind === 'param' ? `%{${part.name}}` : part.text)).join('');
}

export function decode(text) {
  return text.replace(/%\{([A-Za-z_]\w*)\}/g, '{$1}');
}

export async function readLocales() {
  const source = await import(pathToFileURL(RUNTIME_FILE).href);
  return [...source.LOCALES];
}

export async function readReactCatalog() {
  const locales = await readLocales();
  const catalog = {};
  for (const locale of locales) {
    const module = await import(pathToFileURL(path.join(MESSAGES_DIR, `${locale}.ts`)).href);
    catalog[locale] = module.dict;
  }
  return catalog;
}

export const localeFile = (locale) => path.join(CATALOGS_DIR, `${locale}.json`);
export const ENGINE_ENGLISH_FILE = path.join(LOCALES_DIR, 'en.json');

export function newestInput() {
  let newest = 0;
  const visit = (file) => {
    const stat = statSync(file);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(file)) visit(path.join(file, entry));
    } else if (stat.mtimeMs > newest) newest = stat.mtimeMs;
  };
  visit(MESSAGES_DIR);
  visit(RUNTIME_FILE);
  visit(here);
  return newest;
}
