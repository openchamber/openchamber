import { readFileSync } from 'node:fs';
import path from 'node:path';
import { plugin } from 'bun';

// Every string file holds all languages, and a locale dictionary reads one of
// them. The web build cuts the others out (packages/ui/browser/vite-locale-slices.ts);
// without the same cut each test process parsed 8 MB of strings to start.
const LOCALE_DICTIONARY = /[\\/]i18n[\\/]messages[\\/]([a-z]{2}(?:-[A-Z]{2})?)(?:\.settings)?\.ts$/;
const NAMESPACE = 'i18n-locale';

/** The module with only one language left, or the whole module when its shape is not the usual one. */
const sliceLocale = (source: string, locale: string): string => {
  const languages = [...source.matchAll(/^ {2}(['"]?)([a-z]{2}(?:-[A-Z]{2})?)\1: \{$/gm)];
  const own = languages.findIndex((match) => match[2] === locale);
  if (own < 0 || new Set(languages.map((match) => match[2])).size !== languages.length) return source;
  const tail = source.indexOf('\n}', languages[languages.length - 1].index);
  if (tail < 0) return source;
  const end = own + 1 < languages.length ? languages[own + 1].index : tail;
  return source.slice(0, languages[0].index) + source.slice(languages[own].index, end) + source.slice(tail);
};

plugin({
  name: 'openchamber-i18n-locale-slices',
  setup(build) {
    build.onResolve({ filter: /\.i18n$/ }, ({ path: specifier, importer }) => {
      const locale = LOCALE_DICTIONARY.exec(importer)?.[1];
      if (!locale) return undefined;
      return { path: `${path.resolve(path.dirname(importer), specifier)}.ts?${locale}`, namespace: NAMESPACE };
    });
    build.onLoad({ filter: /\.i18n\.ts\?/, namespace: NAMESPACE }, ({ path: id }) => {
      const [file, locale] = id.split('?');
      return { contents: sliceLocale(readFileSync(file, 'utf8'), locale), loader: 'ts' };
    });
  },
});
