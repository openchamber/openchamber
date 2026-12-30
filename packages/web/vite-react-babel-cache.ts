import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type babel from '@rolldown/plugin-babel';
import type { Plugin, PluginOption, Rollup } from 'vite';
import { z } from 'zod';

const require = createRequire(import.meta.url);
const ROOT_PLACEHOLDER = '@@openchamber-checkout-root@@';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const manifestSchema = z.object({ name: z.string().optional(), version: z.string().optional() });
const compiledSchema = z.object({ code: z.string(), map: z.unknown() });
const singleSourceSchema = z.looseObject({ sources: z.tuple([z.string()]) });
const entrySchema = z.union([z.object({ skipped: z.literal(true) }), compiledSchema]);
type Entry = z.infer<typeof entrySchema>;

const WITHOUT_JSX = /\.[cm]?ts(?:$|\?)/;
const HOOK_OR_DIRECTIVE = /use[A-Z0-9]|use (?:memo|forget)/;

export const mayCompile = (code: string, id: string): boolean => !WITHOUT_JSX.test(id) || HOOK_OR_DIRECTIVE.test(code);

const versionOf = (from: NodeRequire, name: string): { version: string; resolve: NodeRequire } | null => {
  try {
    let directory = path.dirname(from.resolve(name));
    while (directory !== path.dirname(directory)) {
      const manifestPath = path.join(directory, 'package.json');
      if (fs.existsSync(manifestPath)) {
        const manifest = manifestSchema.safeParse(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
        if (manifest.success && manifest.data.name === name && manifest.data.version) {
          return { version: manifest.data.version, resolve: createRequire(manifestPath) };
        }
      }
      directory = path.dirname(directory);
    }
  } catch {
    // Not installed where `from` looks.
  }
  return null;
};

const toolVersions = (): string | null => {
  const pluginReact = versionOf(require, '@vitejs/plugin-react');
  if (!pluginReact) return null;
  const pluginBabel = versionOf(require, '@rolldown/plugin-babel');
  if (!pluginBabel) return null;
  const babel = versionOf(pluginBabel.resolve, '@babel/core');
  const compiler = versionOf(pluginReact.resolve, 'babel-plugin-react-compiler');
  if (!babel || !compiler) return null;
  return [pluginReact.version, pluginBabel.version, babel.version, compiler.version].join(':');
};

const pruneOld = (directory: string) => {
  let names: string[];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return;
  }
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const name of names) {
    const file = path.join(directory, name);
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
    } catch {
      // Another dev server removed it first.
    }
  }
};

const readEntry = (file: string) => {
  try {
    const entry = entrySchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return entry.success ? entry.data : null;
  } catch {
    return null;
  }
};

const writeEntry = (directory: string, file: string, value: Entry) => {
  try {
    fs.mkdirSync(directory, { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(value));
    fs.renameSync(temporary, file);
  } catch {
    // The cache is a speed-up; a failed write only costs the next start.
  }
};

export async function cacheReactBabel(plugin: ReturnType<typeof babel>, { directory, root, setup }: { directory: string; root: string; setup: unknown }): Promise<PluginOption[]> {
  const rootPrefix = `${root}${path.sep}`;
  const placeholderPrefix = `${ROOT_PLACEHOLDER}${path.sep}`;
  const toStored = (text: string) => text.split(rootPrefix).join(placeholderPrefix);
  const fromStored = (text: string) => text.split(placeholderPrefix).join(rootPrefix);
  const babelPlugin = await plugin;
  const { transform } = babelPlugin;
  if (!transform || !('handler' in transform)) throw new Error('The React Compiler plugin has no transform to cache');
  const original = transform.handler;
  const api = { setup, transformMiss: original };
  let salt: string | null = null;

  const cached: typeof original = async function cachedTransform(code, id, options) {
    if (!mayCompile(code, id)) return undefined;
    if (salt === null || code.includes(root) || code.includes(ROOT_PLACEHOLDER)) return original.call(this, code, id, options);
    const key = createHash('sha256').update(salt).update('\0').update(toStored(id)).update('\0').update(code).digest('hex');
    const file = path.join(directory, `${key}.json`);
    const hit = readEntry(file);
    if (hit) {
      const now = new Date();
      fs.utimes(file, now, now, () => {});
      if ('skipped' in hit) return undefined;
      const map = hit.map === null ? null : JSON.parse(fromStored(JSON.stringify(hit.map)));
      // SAFETY: entries are written below from the compiler plugin's own result, whose map is Babel's source map.
      return { code: fromStored(hit.code), map: map as Rollup.SourceMapInput };
    }
    const result = await api.transformMiss.call(this, code, id, options);
    if (result === undefined || result === null) {
      writeEntry(directory, file, { skipped: true });
    } else {
      const compiled = compiledSchema.safeParse(result);
      if (compiled.success) {
        const named = singleSourceSchema.safeParse(compiled.data.map);
        const map = named.success ? { ...named.data, sources: [id] } : compiled.data.map ?? null;
        writeEntry(directory, file, { code: toStored(compiled.data.code), map: map === null ? null : JSON.parse(toStored(JSON.stringify(map))) });
        // SAFETY: the map is Babel's own source map with its source renamed.
        return { code: compiled.data.code, map: map as Rollup.SourceMapInput };
      }
    }
    return result;
  };
  transform.handler = cached;

  const enable: Plugin = {
    name: 'openchamber:react-babel-cache',
    api,
    configResolved(config) {
      const versions = toolVersions();
      if (!versions) return;
      salt = JSON.stringify({ setup, versions, root: toStored(`${config.root}${path.sep}`), production: config.isProduction, hmr: config.server.hmr !== false });
      pruneOld(directory);
    },
  };
  return [babelPlugin, enable];
}
