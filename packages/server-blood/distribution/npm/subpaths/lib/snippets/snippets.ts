import fs from 'node:fs';
import path from 'node:path';
import yaml from 'yaml';
import { binding } from '../../native.js';
import { OPENCODE_CONFIG_DIR as config } from '../opencode/config-files.js';
import { writeFileAtomic } from '../opencode/atomic-write.js';
import type * as API from '../../../contracts/lib/snippets/snippets.js';
export type { Snippet, SnippetConfig, SnippetScope, SnippetUpdates } from '../../../contracts/lib/snippets/snippets.js';

type Registry = Map<string, API.Snippet>;
const valid = binding<(name: string) => boolean>('snippets.name');
const register = binding<(map: Registry, canonical: Set<string>, item: API.Snippet) => void>('snippets.register');
const expand = binding<(map: Registry, text: string, preview: boolean) => string>('snippets.expand');
const listeners = new Map<string, Set<(user: boolean) => void>>();
function notify(dir: string, user: boolean) {
  for (const listener of listeners.get(dir) ?? []) listener(user);
}
function check(name: string) {
  if (!valid(name)) throw new Error('Snippet name must use letters, numbers, dashes, or underscores');
}
function roots(dir: string) {
  return [path.join(dir, 'snippets'), path.join(dir, 'snippet')] as const;
}
function writable(dir: string) {
  const [old, current] = roots(dir);
  return fs.existsSync(old) && !fs.existsSync(current) ? old : current;
}
function aliases(values: unknown[]) {
  return values.map(item => String(item).trim()).filter(Boolean);
}
function registry(project?: string | null) {
  const map: Registry = new Map();
  const names = new Set<string>();
  const load = (base: string, source: API.SnippetScope) => {
    for (const root of roots(base)) {
      if (!fs.existsSync(root)) continue;
      for (const file of fs.readdirSync(root)) {
        const name = file.slice(0, -3);
        if (!file.endsWith('.md') || !valid(name)) continue;
        const filePath = path.join(root, file);
        try {
          const text = fs.readFileSync(filePath, 'utf8');
          const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
          const meta: { aliases?: unknown; alias?: unknown; description?: unknown } = match ? Object(yaml.parse(match[1] ?? '')) : {};
          const raw = meta.aliases ?? meta.alias;
          register(map, names, {
            name, content: (match?.[2] ?? text).trim(), aliases: raw ? aliases(Array.isArray(raw) ? raw : [raw]) : [],
            description: typeof meta.description === 'string' ? meta.description : undefined, filePath, source,
          });
        } catch (error) {
          console.warn(`[Snippets] Failed to load ${filePath}:`, error);
        }
      }
    }
  };
  load(config, 'global');
  if (project) load(path.join(project, '.opencode'), 'project');
  return map;
}

export const expandSnippets: typeof API.expandSnippets = (text, project) => expand(registry(project), text || '', false);
export const previewSnippet: typeof API.previewSnippet = (text, project) => expand(registry(project), text || '', true);
export const listSnippets: typeof API.listSnippets = project =>
  [...new Set(registry(project).values())].sort((a, b) => a.name.localeCompare(b.name));
export const getSnippet: typeof API.getSnippet = (name, project) => {
  check(name);
  return registry(project).get(name.toLowerCase()) ?? null;
};

function write(file: string, value: API.SnippetConfig) {
  const names = aliases(value.aliases ?? []);
  const description = value.description?.trim();
  const meta = { ...(names.length > 0 && { aliases: names }), ...(description && { description }) };
  const content = value.content ?? '';
  const text = Object.keys(meta).length ? `---\n${yaml.stringify(meta)}---\n${content ? `\n${content}` : ''}` : content;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, text, { requireAtomic: true });
}
function destination(map: Registry, name: string, scope: string, project?: string | null, owner?: API.Snippet) {
  const conflict = new Error(`Snippet "${name}" already exists`);
  const entry = map.get(name.toLowerCase());
  if (entry && entry !== owner) throw conflict;
  if (scope === 'project' && !project) throw new Error('Project directory is required for project snippets');
  const dir = scope === 'project' && project ? path.join(project, '.opencode') : config;
  const file = path.join(writable(dir), `${name}.md`);
  if (fs.existsSync(file)) {
    if (!owner) throw conflict;
    const src = fs.statSync(owner.filePath);
    const dest = fs.statSync(file);
    if (src.dev !== dest.dev || src.ino !== dest.ino) throw conflict;
  }
  return file;
}
export const createSnippet: typeof API.createSnippet = (name, value, project, scope = 'global') => {
  check(name);
  write(destination(registry(project), name, scope, project), value ?? {});
  if (scope !== 'project') notify(config, true);
  return getSnippet(name, project);
};
export const updateSnippet: typeof API.updateSnippet = (name, updates, project) => {
  check(name);
  const map = registry(project);
  const current = map.get(name.toLowerCase());
  if (!current) throw new Error(`Snippet "${name}" not found`);
  const next = String(updates?.name ?? '').trim() || current.name;
  check(next);
  const scope = updates?.scope === 'project' || updates?.scope === 'global' ? updates.scope : current.source;
  const file = current.filePath;
  const target = next === current.name && scope === current.source ? file : destination(map, next, scope, project, current);
  write(file, { ...current, ...updates });
  if (file !== target) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      fs.renameSync(file, target);
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'EXDEV') throw error;
      writeFileAtomic(target, fs.readFileSync(file, 'utf8'), { requireAtomic: true });
      fs.unlinkSync(file);
    }
  }
  if (current.source === 'global' || scope === 'global') notify(config, true);
  return getSnippet(next, project);
};
export const deleteSnippet: typeof API.deleteSnippet = (name, project) => {
  const current = getSnippet(name, project);
  if (!current) throw new Error(`Snippet "${name}" not found`);
  fs.unlinkSync(current.filePath);
  if (current.source === 'global') notify(config, true);
};

export const createGlobalSnippetFiles: typeof API.createGlobalSnippetFiles = dir => {
  const accepts = (file: string) => file.endsWith('.md') && valid(file.slice(0, -3));
  function files() {
    const result = new Map<string, { path: string; fingerprint: string; duplicate: boolean }>();
    for (const root of roots(dir)) {
      const state = fs.lstatSync(root, { throwIfNoEntry: false });
      if (!state) continue;
      if (!state.isDirectory()) throw new Error('Snippet folder is not a directory');
      for (const name of fs.readdirSync(root).filter(accepts)) {
        const file = path.join(root, name);
        const stat = fs.lstatSync(file);
        if (!stat.isFile()) throw new Error('Snippet is not a regular file');
        const key = name.toLowerCase();
        const fingerprint = `${file}:${stat.ctimeMs}:${stat.mtimeMs}:${stat.size}`;
        result.set(key, { path: file, fingerprint, duplicate: result.has(key) });
      }
    }
    return result;
  }
  return {
    files,
    subscribeChanges(listener) {
      const set = listeners.get(dir) ?? new Set<(user: boolean) => void>();
      listeners.set(dir, set.add(listener));
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(dir);
      };
    },
    importFile(name, mutate) {
      if (!accepts(name) || name.toLowerCase() !== name) throw new Error('Invalid snippet file name');
      const entry = files().get(name);
      const next = mutate(entry ? fs.readFileSync(entry.path) : null);
      if (next === undefined) return 'unchanged';
      if (next === null) {
        if (entry?.duplicate) return 'duplicate';
        if (!entry) return 'written';
        fs.unlinkSync(entry.path);
      } else {
        const text = next.toString('utf8');
        if (!Buffer.from(text).equals(next)) throw new Error('Snippet is not UTF-8');
        const folder = writable(dir);
        fs.mkdirSync(folder, { recursive: true });
        writeFileAtomic(entry?.path ?? path.join(folder, name), text, { requireAtomic: true });
      }
      notify(dir, false);
      return 'written';
    },
  };
};
