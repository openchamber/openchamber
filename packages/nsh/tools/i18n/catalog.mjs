// The translations of the React app (packages/ui/src/lib/i18n/messages) as
// the NSH app reads them: one JSON file per locale, English in `locales/`
// (rust-i18n's format, bundled) and the others in src/lib/i18n/catalogs
// (fetched on demand), written by `codegen.mjs`. Shared by the generator and
// its check.
//
// React writes a parameter as `{name}` and NSH as `%{name}`; ICU blocks
// (`{count, plural, one {# file} other {# files}}`) stay as written, since
// the app's own `t` (src/lib/i18n) applies them. `decode(encode(text))`
// gives back the React text exactly, which `codegen.mjs --check` proves for
// every key of every locale.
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

// The top-level `{...}` groups of a message, with nesting: a simple
// parameter (`{name}`), an ICU block, or text React leaves as it is.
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

// The parameters a message takes, by name: `string` for `{name}`, the ICU
// type for an ICU block's argument.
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

// The inverse of `encode` on its output: `%{name}` back to `{name}` outside
// ICU blocks. A `%` that is React text before a parameter (Turkish
// `%{percent}`, "%42") is encoded as `%%{percent}` and comes back as it was.
export function decode(text) {
  return text.replace(/%\{([A-Za-z_]\w*)\}/g, '{$1}');
}

export async function readLocales() {
  const source = await import(pathToFileURL(RUNTIME_FILE).href);
  return [...source.LOCALES];
}

// Every locale's assembled dictionary, as the React app loads it
// (`messages/<locale>.ts` `dict`).
export async function readReactCatalog() {
  const locales = await readLocales();
  const catalog = {};
  for (const locale of locales) {
    const module = await import(pathToFileURL(path.join(MESSAGES_DIR, `${locale}.ts`)).href);
    catalog[locale] = module.dict;
  }
  return catalog;
}

// English is the bundled base (`locales/`, which NSH's `t` and its types
// read); every other language is an asset the app fetches when it switches
// to it, as the React app imports a dictionary on demand.
export function localeFile(locale) {
  return locale === 'en' ? path.join(LOCALES_DIR, 'en.json') : path.join(CATALOGS_DIR, `${locale}.json`);
}

// The newest modification time among the generator's inputs.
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
