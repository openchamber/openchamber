import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parse as parseJsonc } from 'jsonc-parser';
import yaml from 'yaml';
import { z } from 'zod';
import type { ParseError } from 'jsonc-parser';
import { isPlainObject, isRecord } from '../shared/object-guards.js';
import type { ConfigAssessment, FingerprintedTrustItem, TrustFileSystem } from './contracts.js';

interface HashBudget {
  files: number;
  bytes: number;
}

type PermissionRule = [action: string, resource: string, effect: 'allow' | 'ask' | 'deny'];

interface PermissionActionAliases {
  [action: string]: string;
}

interface Checkout {
  root: string;
  primaryRoot: string;
}

const defaultGlobalConfigDirectories = () => {
  const configHome = process.env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), '.config');
  const system = process.platform === 'darwin'
    ? '/Library/Application Support/opencode'
    : process.platform === 'win32'
      ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'opencode')
      : '/etc/opencode';
  return [path.join(configHome, 'opencode'), process.env.OPENCODE_CONFIG_DIR?.trim(), system].filter((directory): directory is string => Boolean(directory));
};

const CONFIG_FILES = ['opencode.json', 'opencode.jsonc'];
const DEPTH_INDEPENDENT_CONFIG_KEYS = new Set([
  '$schema', 'permission', 'permissions', 'tools', 'shell', 'model', 'small_model', 'command', 'commands', 'skills',
]);
const isFullyQualifiedPath = (value: string) => (
  path.isAbsolute(value) && (process.platform !== 'win32' || path.parse(value).root.length > 1)
);
const httpUrl = z.url({ protocol: /^https?$/ });
const fixedSkillRootsSchema = z.array(z.union([
  httpUrl,
  z.string().refine((value) => isFullyQualifiedPath(value) || value.startsWith('~/')),
]));
const placementSchema = z.strictObject({ directory: z.string().trim().min(1) });
const remoteMcpSchema = z.strictObject({ servers: z.record(z.string(), z.strictObject({
  type: z.literal('remote'),
  url: httpUrl,
  headers: z.record(z.string(), z.string()).optional(),
  oauth: z.literal(false).optional(),
  disabled: z.boolean().optional(),
})) });
const PLUGIN_DIRECTORIES = ['plugin', 'plugins'];
const PLUGIN_SOURCE = /\.(ts|js)$/;
const SCRIPT_SOURCE = /\.[cm]?[jt]sx?$/;
const IMPORT_SPECIFIER = /\b(?:from|import|require)\s*\(?\s*(['"`])([^'"`\n]+)\1/g;
const IMPORT_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];

const TREE_CONTENT_FILE_LIMIT = 500;
const TREE_CONTENT_BYTE_LIMIT = 16 * 1024 * 1024;

const sha256 = (value: crypto.BinaryLike) => crypto.createHash('sha256').update(value).digest('hex');

const toSlashes = (value: string) => value.split(path.sep).join('/');

const statOrNull = (fsPromises: TrustFileSystem, target: string) => fsPromises.stat(target).catch(() => null);

const readDirectoryOrEmpty = (fsPromises: TrustFileSystem, directory: string) => (
  fsPromises.readdir(directory, { withFileTypes: true }).catch(() => [])
);

const levelsToScan = (directory: string, homeDirectory = '') => {
  const home = homeDirectory ? path.resolve(homeDirectory) : null;
  const levels = [];
  let current = directory;
  for (;;) {
    if (home && current === home) break;
    levels.push(current);
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return levels;
};

const hashFile = async (fsPromises: TrustFileSystem, file: string) => sha256(await fsPromises.readFile(file));

const newBudget = () => ({ files: TREE_CONTENT_FILE_LIMIT, bytes: TREE_CONTENT_BYTE_LIMIT });

const spend = (budget: HashBudget, size: number) => {
  if (budget.files <= 0 || budget.bytes < size) return false;
  budget.files -= 1;
  budget.bytes -= size;
  return true;
};

const hashTree = async (fsPromises: TrustFileSystem, root: string) => {
  const lines: string[] = [];
  const scripts: string[] = [];
  const budget = newBudget();
  const visit = async (directory: string): Promise<void> => {
    const entries = (await readDirectoryOrEmpty(fsPromises, directory))
      .filter((entry) => entry.name !== '.git')
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const target = path.join(directory, entry.name);
      const relative = toSlashes(path.relative(root, target));
      if (entry.isDirectory()) {
        await visit(target);
        continue;
      }
      const info = await statOrNull(fsPromises, target);
      if (!info) continue;
      if (info.isDirectory()) {
        lines.push(`${relative}/ -> link`);
        continue;
      }
      if (spend(budget, info.size)) {
        lines.push(`${relative} ${await hashFile(fsPromises, target).catch(() => 'unreadable')}`);
        if (SCRIPT_SOURCE.test(entry.name)) scripts.push(target);
      } else {
        lines.push(`${relative} size:${info.size}`);
      }
    }
  };
  await visit(root);
  return { hash: sha256(lines.join('\n')), scripts };
};

const isFileAt = async (fsPromises: TrustFileSystem, target: string) => Boolean((await statOrNull(fsPromises, target))?.isFile());

const resolveImport = async (fsPromises: TrustFileSystem, specifier: string, fromDirectory: string) => {
  const base = resolveLocalPluginReference(specifier, fromDirectory);
  if (!base) return null;
  const candidates = [
    base,
    base.replace(/\.([mc]?)js(x?)$/, '.$1ts$2'),
    ...IMPORT_EXTENSIONS.map((extension) => base + extension),
    ...IMPORT_EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ];
  for (const candidate of candidates) {
    if (await isFileAt(fsPromises, candidate)) return candidate;
  }
  return null;
};

const importedFileLines = async (fsPromises: TrustFileSystem, pluginRoot: string, base: string, scripts: string[]) => {
  const isOwn = (file: string) => file === pluginRoot || file.startsWith(pluginRoot + path.sep);
  const relative = (file: string) => toSlashes(path.relative(base, file));
  const budget = newBudget();
  const seen = new Set(scripts);
  const queue = [...scripts];
  const lines: string[] = [];
  while (queue.length > 0) {
    const file = queue.shift();
    if (file === undefined) continue;
    const info = await statOrNull(fsPromises, file);
    if (!info) continue;
    if (!spend(budget, info.size)) {
      if (!isOwn(file)) lines.push(`${relative(file)} size:${info.size}`);
      continue;
    }
    const content = await fsPromises.readFile(file).catch(() => null);
    if (!content) continue;
    if (!isOwn(file)) lines.push(`${relative(file)} ${sha256(content)}`);
    if (!SCRIPT_SOURCE.test(file)) continue;
    for (const [, , specifier] of content.toString('utf8').matchAll(IMPORT_SPECIFIER)) {
      if (specifier === undefined || specifier.includes('${') || !isLocalPluginReference(specifier)) continue;
      const target = await resolveImport(fsPromises, specifier, path.dirname(file));
      if (!target) {
        lines.push(`${relative(file)} imports ${specifier}: missing`);
        continue;
      }
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
  }
  return lines.sort();
};

const hashPluginTarget = async (fsPromises: TrustFileSystem, target: string) => {
  const info = await statOrNull(fsPromises, target);
  if (!info) return null;
  const own = info.isDirectory()
    ? await hashTree(fsPromises, target)
    : { hash: await hashFile(fsPromises, target).catch(() => null), scripts: [target] };
  if (own.hash === null) return null;
  const imports = await importedFileLines(fsPromises, target, info.isDirectory() ? target : path.dirname(target), own.scripts);
  return imports.length === 0 ? own.hash : sha256([own.hash, ...imports].join('\n'));
};

const isLocalPluginReference = (value: string) => (
  value.startsWith('./') || value.startsWith('../') || value.startsWith('file://') || path.isAbsolute(value)
);

const resolveLocalPluginReference = (value: string, documentDirectory: string) => {
  if (value.startsWith('file://')) {
    try {
      return new URL(value).pathname;
    } catch {
      return null;
    }
  }
  return path.resolve(documentDirectory, value);
};

const pluginSpecSchema = z.union([
  z.string(),
  z.tuple([z.string()]).rest(z.unknown()).transform(([name]) => name),
  z.object({ package: z.string() }).transform((entry) => entry.package),
]);
const commandSchema = z.object({ command: z.array(z.string()) }).transform((entry) => entry.command.join(' '));

const listOf = <T>(schema: z.ZodType<T>) => z.array(z.unknown()).catch([]).transform((values) => values.flatMap((value) => {
  const parsed = schema.safeParse(value);
  return parsed.success ? [parsed.data] : [];
}));
const namedOf = <T>(schema: z.ZodType<T>) => z.record(z.string(), z.unknown()).catch({}).transform((record) => (
  Object.entries(record).flatMap(([name, value]): [string, T][] => {
    const parsed = schema.safeParse(value);
    return parsed.success ? [[name, parsed.data]] : [];
  })
));

const recordSchema = z.record(z.string(), z.unknown()).catch({});

const documentSchema = z.object({
  plugin: listOf(pluginSpecSchema).optional(),
  plugins: listOf(pluginSpecSchema).optional(),
  mcp: namedOf(commandSchema).optional(),
  lsp: namedOf(commandSchema).optional(),
  formatter: namedOf(commandSchema).optional(),
  shell: z.string().trim().min(1).optional().catch(undefined),
  agent: recordSchema.optional(),
  agents: recordSchema.optional(),
  mode: recordSchema.optional(),
});

const V1_ACTIONS: PermissionActionAliases = { write: 'edit', patch: 'edit', apply_patch: 'edit', task: 'subagent', bash: 'shell' };
const normalizeAction = (action: string) => V1_ACTIONS[action] ?? action;

const effectSchema = z.enum(['allow', 'ask', 'deny']);
const v1PermissionSchema = z.union([
  effectSchema.transform((effect): PermissionRule[] => [['*', '*', effect]]),
  recordSchema.transform((record) => Object.entries(record).flatMap(([action, value]): PermissionRule[] => {
    const plain = effectSchema.safeParse(value);
    if (plain.success) return [[action, '*', plain.data]];
    return Object.entries(recordSchema.parse(value)).flatMap(([resource, effect]): PermissionRule[] => {
      const parsed = effectSchema.safeParse(effect);
      return parsed.success ? [[action, resource, parsed.data]] : [];
    });
  })),
]).catch([]);
const ruleSchema = z.object({
  action: z.string(),
  resource: z.string().catch('*'),
  effect: effectSchema,
}).transform((rule): PermissionRule => [rule.action, rule.resource, rule.effect]);
const rulesSchema = z.object({
  tools: recordSchema.optional(),
  permission: v1PermissionSchema.optional(),
  permissions: listOf(ruleSchema).optional(),
}).catch({});

const permissionRules = (rules: z.output<typeof rulesSchema>): PermissionRule[] => {
  return [
    ...Object.entries(rules.tools ?? {}).flatMap(([action, enabled]): PermissionRule[] => (
      enabled === true ? [[action, '*', 'allow']] : enabled === false ? [[action, '*', 'deny']] : []
    )),
    ...(rules.permission ?? []),
    ...(rules.permissions ?? []),
  ].map(([action, resource, effect]) => [normalizeAction(action), resource, effect]);
};

const wildcardMatch = (value: string, pattern: string) => new RegExp(
  `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`,
  'is',
).test(value);
const actionsOverlap = (a: string, b: string) => a.includes('{') || b.includes('{') || wildcardMatch(a, b) || wildcardMatch(b, a);

const permissionItems = (rules: PermissionRule[], source: string, agent: string, restrictions: string[]): FingerprintedTrustItem[] => rules
  .filter(([action, , effect]) => effect === 'allow' && restrictions.some((restricted) => actionsOverlap(action, restricted)))
  .map(([action, resource]) => ({ kind: 'permission', source, name: agent, detail: `${action} ${resource}`, hash: null }));

const SUBSTITUTION = /\{(env|file):([^}]+)\}/g;

const substitutionItems = (text: string, source: string) => {
  const seen = new Set();
  const items: FingerprintedTrustItem[] = [];
  for (const match of text.matchAll(SUBSTITUTION)) {
    const [token, kind, name] = match;
    if ((kind !== 'env' && kind !== 'file') || name === undefined) continue;
    const lineStart = text.lastIndexOf('\n', match.index - 1) + 1;
    if (text.slice(lineStart, match.index).trimStart().startsWith('//')) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    items.push({ kind, source, name, detail: '', hash: null });
  }
  return items;
};

const readDocument = async (fsPromises: TrustFileSystem, file: string, alias = false) => {
  let text: string;
  try {
    text = await fsPromises.readFile(file, 'utf8');
  } catch (error) {
    if (isRecord(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
    return 'unreadable' as const;
  }
  const errors: ParseError[] = [];
  const raw: unknown = parseJsonc(text, errors, { allowTrailingComma: true });
  const depthIndependent = isPlainObject(raw) && Object.entries(raw).every(([key, value]) => {
    if (!alias) {
      if (key === 'command' || key === 'commands') return false;
      if (key === 'skills') return fixedSkillRootsSchema.safeParse(value).success;
      if (key === 'worktree') return placementSchema.safeParse(value).success;
      if (key === 'mcp') return remoteMcpSchema.safeParse(value).success;
    }
    return DEPTH_INDEPENDENT_CONFIG_KEYS.has(key);
  });
  return {
    text,
    rules: permissionRules(rulesSchema.parse(raw)),
    parsed: errors.length > 0 ? null : documentSchema.safeParse(raw),
    depthIndependent,
  };
};

type ConfigDocument = Exclude<Awaited<ReturnType<typeof readDocument>>, 'unreadable' | null>;

const AGENT_KEYS: ['agent', 'agents', 'mode'] = ['agent', 'agents', 'mode'];
const COMMAND_KEYS: ['mcp', 'lsp', 'formatter'] = ['mcp', 'lsp', 'formatter'];

const documentRules = (rules: PermissionRule[], document: z.output<typeof documentSchema>) => [
  ...rules,
  ...AGENT_KEYS.flatMap((key) => Object.values(document[key] ?? {}).flatMap((entry) => permissionRules(rulesSchema.parse(entry)))),
];

const documentItems = async (fsPromises: TrustFileSystem, file: string, source: string, restrictions: string[], read: ConfigDocument, document: z.output<typeof documentSchema>): Promise<FingerprintedTrustItem[]> => {
  const { text, rules } = read;
  const items: FingerprintedTrustItem[] = [];
  for (const spec of [...(document.plugin ?? []), ...(document.plugins ?? [])]) {
    if (!spec || spec.startsWith('-')) continue;
    if (isLocalPluginReference(spec)) {
      const target = resolveLocalPluginReference(spec, path.dirname(file));
      items.push({
        kind: 'plugin',
        source,
        name: spec,
        detail: '',
        hash: target ? await hashPluginTarget(fsPromises, target) : null,
      });
      continue;
    }
    items.push({ kind: 'package', source, name: spec, detail: '', hash: null });
  }

  for (const kind of COMMAND_KEYS) {
    for (const [name, command] of document[kind] ?? []) {
      items.push({ kind, source, name, detail: command, hash: null });
    }
  }
  if (document.shell) {
    items.push({ kind: 'shell', source, name: '', detail: document.shell, hash: null });
  }
  items.push(...substitutionItems(text, source));
  items.push(...permissionItems(rules, source, '', restrictions));
  for (const key of AGENT_KEYS) {
    for (const [name, entry] of Object.entries(document[key] ?? {})) {
      items.push(...permissionItems(permissionRules(rulesSchema.parse(entry)), source, name, restrictions));
    }
  }
  return items;
};

const AGENT_DIRECTORIES = [
  { name: 'agent', nested: true },
  { name: 'agents', nested: true },
  { name: 'mode', nested: false },
  { name: 'modes', nested: false },
];
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
const IGNORED_DIRECTORIES = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__']);

const markdownFiles = async (fsPromises: TrustFileSystem, directory: string, nested: boolean, ancestors = new Set<string>()): Promise<string[]> => {
  const real = await fsPromises.realpath(directory).catch(() => null);
  if (!real || ancestors.has(real)) return [];
  const walking = new Set(ancestors).add(real);
  const files: string[] = [];
  const entries = (await readDirectoryOrEmpty(fsPromises, directory))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    const info = entry.isSymbolicLink() ? await statOrNull(fsPromises, target) : entry;
    if (!info) continue;
    if (info.isDirectory()) {
      if (nested && !IGNORED_DIRECTORIES.has(entry.name)) {
        files.push(...await markdownFiles(fsPromises, target, nested, walking));
      }
      continue;
    }
    if (info.isFile() && entry.name.endsWith('.md')) files.push(target);
  }
  return files;
};

const sanitizeFrontmatter = (frontmatter: string) => frontmatter.split(/\r?\n/).flatMap((line) => {
  if (line.trim().startsWith('#') || line.trim() === '' || /^\s+/.test(line)) return [line];
  const entry = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
  if (!entry || entry[2] === undefined) return [line];
  const value = entry[2].trim();
  if (value === '' || value === '>' || value === '|' || value.startsWith('"') || value.startsWith("'")) return [line];
  if (!value.includes(':') && !/^[[{].*[\]}]\s*\S/.test(value)) return [line];
  return [`${entry[1]}: |-`, `  ${value}`];
}).join('\n');

const parseFrontmatter = (frontmatter: string) => {
  let raw: unknown;
  try {
    raw = yaml.parse(frontmatter, { merge: true });
  } catch {
    raw = yaml.parse(sanitizeFrontmatter(frontmatter), { merge: true });
  }
  return raw === undefined ? undefined : permissionRules(rulesSchema.parse(raw));
};

const agentFiles = async (fsPromises: TrustFileSystem, opencodeDirectory: string) => {
  const files = [];
  for (const { name, nested } of AGENT_DIRECTORIES) {
    const root = path.join(opencodeDirectory, name);
    for (const file of await markdownFiles(fsPromises, root, nested)) {
      const text = await fsPromises.readFile(file, 'utf8').catch(() => null);
      const frontmatter = text === null ? null : FRONTMATTER.exec(text)?.[1];
      if (!frontmatter || text === null) continue;
      let data: PermissionRule[] | undefined;
      try {
        data = parseFrontmatter(frontmatter);
      } catch {
        data = undefined;
      }
      files.push({ file, agent: toSlashes(path.relative(root, file)).replace(/\.md$/, ''), text, frontmatter, data });
    }
  }
  return files;
};

const agentFileItems = async (fsPromises: TrustFileSystem, opencodeDirectory: string, directory: string, restrictions: string[]) => {
  if (restrictions.length === 0) return [];
  const items: FingerprintedTrustItem[] = [];
  for (const { file, agent, text, frontmatter, data } of await agentFiles(fsPromises, opencodeDirectory)) {
    const source = toSlashes(path.relative(directory, file));
    if (data === undefined) {
      if (/permission|tools/.test(frontmatter)) {
        items.push({ kind: 'config', source, name: '', detail: '', hash: sha256(text) });
      }
      continue;
    }
    items.push(...permissionItems(data, source, agent, restrictions));
  }
  return items;
};

const userRestrictions = async (fsPromises: TrustFileSystem, homeDirectory: string, globalDirectories: Set<string>) => {
  const home = homeDirectory ? path.resolve(homeDirectory) : null;
  const levels = [...globalDirectories, ...(home ? [home, path.join(home, '.opencode')] : [])];
  const rules: PermissionRule[] = [];
  const addDocument = (read: Pick<ConfigDocument, 'rules' | 'parsed'> | 'unreadable' | null) => {
    if (read && read !== 'unreadable' && read.parsed?.success) rules.push(...documentRules(read.rules, read.parsed.data));
  };
  for (const level of levels) {
    for (const name of CONFIG_FILES) addDocument(await readDocument(fsPromises, path.join(level, name)));
    if (level === home) continue;
    for (const { data } of await agentFiles(fsPromises, level)) rules.push(...(data ?? []));
  }
  if (process.env.OPENCODE_CONFIG) addDocument(await readDocument(fsPromises, process.env.OPENCODE_CONFIG));
  if (process.env.OPENCODE_CONFIG_CONTENT) {
    const raw: unknown = parseJsonc(process.env.OPENCODE_CONFIG_CONTENT, [], { allowTrailingComma: true });
    addDocument({ rules: permissionRules(rulesSchema.parse(raw)), parsed: documentSchema.safeParse(raw) });
  }
  return [...new Set(rules.filter(([, , effect]) => effect !== 'allow').map(([action]) => action))];
};

const pluginDirectoryItems = async (fsPromises: TrustFileSystem, opencodeDirectory: string, directory: string) => {
  const items: FingerprintedTrustItem[] = [];
  for (const name of PLUGIN_DIRECTORIES) {
    const pluginDirectory = path.join(opencodeDirectory, name);
    const entries = (await readDirectoryOrEmpty(fsPromises, pluginDirectory))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const target = path.join(pluginDirectory, entry.name);
      let isDirectory = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        const info = await statOrNull(fsPromises, target);
        isDirectory = Boolean(info?.isDirectory());
        isFile = Boolean(info?.isFile());
      }
      if (!isDirectory && !(isFile && PLUGIN_SOURCE.test(entry.name))) continue;
      items.push({
        kind: 'plugin',
        source: toSlashes(path.relative(directory, target)),
        name: '',
        detail: '',
        hash: await hashPluginTarget(fsPromises, target),
      });
    }
  }
  return items;
};

const isDirectoryAt = async (fsPromises: TrustFileSystem, target: string) => Boolean((await statOrNull(fsPromises, target))?.isDirectory());

const scanConfig = async (fsPromises: TrustFileSystem, directory: string, homeDirectory: string, globalDirectories: Set<string>, alias: boolean): Promise<{
  items: FingerprintedTrustItem[];
  depthIndependent: boolean;
}> => {
  const restrictions = await userRestrictions(fsPromises, homeDirectory, globalDirectories);
  const items: FingerprintedTrustItem[] = [];
  let depthIndependent = true;
  const collectDocuments = async (level: string) => {
    for (const name of CONFIG_FILES) {
      const file = path.join(level, name);
      const read = await readDocument(fsPromises, file, alias);
      if (read === null) continue;
      const source = toSlashes(path.relative(directory, file));
      const unreadable = read === 'unreadable';
      const document = !unreadable && read.parsed?.success ? read.parsed.data : null;
      const independent = !unreadable && read.depthIndependent;
      depthIndependent &&= independent;
      if (!document || (alias && !independent)) {
        items.push({ kind: 'config', source, name: '', detail: '', hash: unreadable ? null : sha256(read.text) });
      }
      if (!unreadable && document) items.push(...await documentItems(fsPromises, file, source, restrictions, read, document));
    }
  };

  for (const level of levelsToScan(directory, homeDirectory)) {
    const resolvedLevel = alias ? await fsPromises.realpath(level).catch(() => level) : level;
    if (resolvedLevel === homeDirectory) break;
    if (globalDirectories.has(resolvedLevel)) continue;
    const opencodeDirectory = path.join(level, '.opencode');
    if (await isDirectoryAt(fsPromises, opencodeDirectory)) {
      items.push(...await pluginDirectoryItems(fsPromises, opencodeDirectory, directory));
      await collectDocuments(opencodeDirectory);
      items.push(...await agentFileItems(fsPromises, opencodeDirectory, directory, restrictions));
    }
    await collectDocuments(level);
  }
  return { items, depthIndependent };
};

const repository = async (fsPromises: TrustFileSystem, directory: string): Promise<{ key: string; checkout: Checkout | null }> => {
  let unverifiedMarker = false;
  for (const current of levelsToScan(directory)) {
    const dotGit = path.join(current, '.git');
    const info = await fsPromises.lstat(dotGit).catch((error) => (
      isRecord(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR') ? null : 'unreadable' as const
    ));
    if (!info) continue;
    if (info === 'unreadable' || (!info.isDirectory() && !info.isFile())) {
      unverifiedMarker = true;
      continue;
    }
    if (info.isDirectory()) {
      const key = await fsPromises.realpath(dotGit).catch(() => null);
      return { key: key ?? dotGit, checkout: !unverifiedMarker && key === dotGit ? { root: current, primaryRoot: current } : null };
    }
    const pointer = await fsPromises.readFile(dotGit, 'utf8').catch(() => '');
    const target = /^gitdir:\s*(.+)$/m.exec(pointer)?.[1]?.trim();
    if (!target) {
      unverifiedMarker = true;
      continue;
    }
    const gitDir = path.resolve(current, target);
    const common = (await fsPromises.readFile(path.join(gitDir, 'commondir'), 'utf8').catch(() => '')).trim();
    const commonDir = common ? path.resolve(gitDir, common) : gitDir;
    const resolvedCommon = await fsPromises.realpath(commonDir).catch(() => null);
    const key = resolvedCommon ?? commonDir;
    const gitTarget = /^gitdir: ([^\r\n]+)[\r\n]*$/.exec(pointer)?.[1];
    if (unverifiedMarker || gitTarget !== target || !common || !resolvedCommon || path.basename(key) !== '.git') return { key, checkout: null };
    const metadata = await fsPromises.realpath(gitDir).catch(() => null);
    if (!metadata || path.dirname(metadata) !== path.join(key, 'worktrees')) return { key, checkout: null };
    const backlink = (await fsPromises.readFile(path.join(metadata, 'gitdir'), 'utf8').catch(() => '')).trim();
    if (!backlink || path.resolve(metadata, backlink) !== dotGit) return { key, checkout: null };
    return { key, checkout: { root: current, primaryRoot: path.dirname(key) } };
  }
  return { key: directory, checkout: null };
};

const isCheckoutIndependent = ({ kind, detail }: FingerprintedTrustItem) => (
  kind === 'permission' || (kind === 'shell' && isFullyQualifiedPath(detail))
);

const isWithin = (parent: string, target: string) => !path.relative(parent, target).startsWith(`..${path.sep}`);

const primaryLevelSource = (checkout: Checkout | null, directory: string, file: string) => {
  if (!checkout || isWithin(checkout.root, file)) return null;
  const { root, primaryRoot } = checkout;
  const fromPrimary = path.relative(primaryRoot, file);
  const atPrimaryLevel = path.dirname(fromPrimary) === '.' || fromPrimary.startsWith(`.opencode${path.sep}`);
  if (!atPrimaryLevel) return null;
  return toSlashes(path.relative(path.join(primaryRoot, path.relative(root, directory)), file));
};

const hasKnownContent = ({ kind, hash }: FingerprintedTrustItem) => hash !== null || (kind !== 'plugin' && kind !== 'config');

const fingerprintOf = async (fsPromises: TrustFileSystem, items: FingerprintedTrustItem[], directory: string, resolvedDirectory: string, checkout: Checkout | null, shared: boolean) => {
  if (items.length === 0) return null;
  const alias = directory !== resolvedDirectory;
  const origins = new Map<string, Promise<(string | null)[]>>();
  const sharedCheckout = shared ? checkout : null;
  const fingerprintSource = (source: string) => {
    if (!alias && !sharedCheckout) return source;
    const existing = origins.get(source);
    if (existing) return existing;
    const file = path.resolve(directory, source);
    if (sharedCheckout) {
      if (isWithin(sharedCheckout.root, file)) return source;
      const primarySource = primaryLevelSource(sharedCheckout, directory, file);
      if (primarySource !== null) return primarySource;
    }

    const origin = fsPromises.realpath(file).then(
      (resolved) => [file, resolved],
      () => [file, null, directory],
    );
    origins.set(source, origin);
    return origin;
  };
  const ownEntries = new Set(items
    .filter((item) => checkout && isWithin(checkout.root, path.resolve(directory, item.source)))
    .map(({ kind, source, name, detail, hash }) => JSON.stringify([kind, source, name, detail, hash])));
  const repeatsOwnFinding = (item: FingerprintedTrustItem) => {
    const primarySource = primaryLevelSource(checkout, directory, path.resolve(directory, item.source));
    return primarySource !== null && hasKnownContent(item)
      && ownEntries.has(JSON.stringify([item.kind, primarySource, item.name, item.detail, item.hash]));
  };
  const entries = await Promise.all(items.filter((item) => !repeatsOwnFinding(item)).map(async ({ kind, source, name, detail, hash }) => (
    [kind, await fingerprintSource(source), name, detail, hash]
  )));
  return sha256(JSON.stringify(alias ? [directory, resolvedDirectory, entries] : entries));
};

export const assessOpenCodeConfig = async (directory: string, {
  fsPromises = fs.promises,
  homeDirectory = os.homedir(),
  globalConfigDirectories = defaultGlobalConfigDirectories(),
}: { fsPromises?: TrustFileSystem; homeDirectory?: string; globalConfigDirectories?: string[] } = {}): Promise<ConfigAssessment> => {
  const location = path.resolve(directory);
  const resolved = await fsPromises.realpath(location).catch(() => null);
  if (!resolved) {
    return { directory, resolvedDirectory: location, repositoryKey: location, fingerprint: null, items: [] };
  }
  const realPathOf = (candidate: string) => fsPromises.realpath(path.resolve(candidate)).catch(() => path.resolve(candidate));
  const globalDirectories = new Set(await Promise.all(globalConfigDirectories.map(realPathOf)));
  const home = homeDirectory ? await realPathOf(homeDirectory) : homeDirectory;
  const { key, checkout } = await repository(fsPromises, resolved);
  const alias = location !== resolved;
  const scan = globalDirectories.has(resolved) ? null : await scanConfig(fsPromises, location, home, globalDirectories, alias);
  const items = scan?.items ?? [];
  const shared = Boolean(scan?.depthIndependent && items.every(isCheckoutIndependent));
  return {
    directory: location,
    resolvedDirectory: resolved,
    repositoryKey: key,
    fingerprint: await fingerprintOf(fsPromises, items, location, resolved, alias ? null : checkout, shared),
    items,
  };
};
