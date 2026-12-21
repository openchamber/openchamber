import { fileURLToPath } from 'node:url';

import { LOCALES } from '../packages/ui/src/lib/i18n/runtime.ts';

const messagesDir = 'packages/ui/src/lib/i18n/messages';
const dir = new URL(`../${messagesDir}/`, import.meta.url);
const catalogs = await Promise.all(LOCALES.map(async (locale) => {
  const { dict } = await import(new URL(`${locale}.ts`, dir).href);
  return { locale, keys: new Set(Object.keys(dict)) };
}));

const keys = new Set(catalogs.flatMap(({ keys }) => [...keys]));
const missing = [];
for (const key of keys) {
  const locales = catalogs.filter(({ keys }) => !keys.has(key)).map(({ locale }) => locale);
  if (locales.length > 0) missing.push({ key, locales });
}

if (missing.length > 0) {
  const definitions = new Map();
  const missingKeys = new Set(missing.map(({ key }) => key));
  const files = new Bun.Glob('*.ts').scanSync({ cwd: fileURLToPath(dir) });
  for (const file of files) {
    if (file.endsWith('.test.ts')) continue;
    const lines = (await Bun.file(new URL(file, dir)).text()).split('\n');
    for (const [index, line] of lines.entries()) {
      const key = /^\s*['"]([^'"]+)['"]\s*:/.exec(line)?.[1];
      if (missingKeys.has(key) && !definitions.has(key)) {
        definitions.set(key, `${messagesDir}/${file}:${index + 1}`);
      }
    }
  }
  for (const { key, locales } of missing) {
    console.error(`${definitions.get(key) ?? messagesDir}: "${key}" is missing from ${locales.join(', ')}.`);
  }
  console.error('A t() key missing from a locale file shows the raw key to people; add it to every locale.');
  process.exitCode = 1;
} else {
  console.log(`${keys.size} keys in each of ${catalogs.length} locales.`);
}
