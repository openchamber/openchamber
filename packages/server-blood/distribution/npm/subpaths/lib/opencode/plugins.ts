import fs from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import { OPENCODE_CONFIG_DIR, getFolderConfigPaths, getLayerError, getProjectConfigCandidates, readConfigFile,
  readConfigLayer, readConfigLayers, writeConfig, type OpenCodeConfigLayer, type OpenCodeConfigLayers } from './config-files.js';
import { isPluginControlSpec, parsedKindForSpec } from './plugin-spec.js';
import { isPluginDenialOverridden, pluginPolicyResource, pluginSwitchState, type PluginSwitchStore } from './plugin-switches.js';
import { PLUGIN_SECTION, toPluginEntity, fromPluginEntity, readPluginList } from './config-v2.js';
import { toLoadablePluginSpec } from './loadable-plugin-spec.js';
import { canonicalPluginPath, isExistingPluginFileName, pluginDirEntryKind, resolveLocalPluginPath } from './plugin-paths.js';
import { isString } from '../shared/object-guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type * as API from '../../../contracts/lib/opencode/plugins.js';

type Directory = string | null | undefined;
type Store = PluginSwitchStore | null | undefined;
type Source = { filePath: string; config: OpenCodeConfigLayer; scope: API.PluginScope };
type SyncSource = Pick<Source, 'filePath' | 'config'>;
type Host = typeof host;
type Switch = ReturnType<typeof API.setPluginEntryEnabled>;
type Serialized = ReturnType<typeof API.serializePluginEntry>;
const value = binding<{
  (io: Host, mode: 'decode', raw: string): ReturnType<typeof API.decodePluginId>;
  (io: Host, mode: 'parse', raw: JsonValue | undefined): API.ParsedPlugin;
  (io: Host, mode: 'serialize', raw: API.PluginInput | null | undefined): Serialized;
}>('core.pluginValue');
const sync = binding<{
  (io: Host, files: SyncSource[]): ReturnType<typeof API.readSyncPluginEntries>;
  (io: Host, files: SyncSource[], spec: string, mutate: Parameters<typeof API.importSyncPluginEntry>[2], fallback: SyncSource): void;
}>('core.pluginSync');
const globalEntry = binding<{
  (io: Host, op: 'list', dir: undefined, layers?: OpenCodeConfigLayers): ReturnType<typeof API.readGlobalPluginEntries>;
  (io: Host, op: 'add', dir: string): ReturnType<typeof API.addGlobalPluginEntry>;
  (io: Host, op: 'remove', dir: string): ReturnType<typeof API.removeGlobalPluginEntry>;
}>('core.pluginGlobal');
const entry = binding<{
  (io: Host, op: 'list', dir: Directory, id: undefined, store: Store): API.PluginEntry[];
  (io: Host, op: 'list', dir: Directory, id: string, store: Store): API.PluginEntry | null;
  (io: Host, op: 'create', dir: Directory, input: API.PluginInput): void;
  (io: Host, op: 'update', dir: Directory, id: string, store: undefined, updates: API.PluginInput | null | undefined, paired: boolean): void;
  (io: Host, op: 'delete', dir: Directory, id: string): void;
  (io: Host, op: 'switch', dir: Directory, id: string, store: Store, enabled: boolean): Switch;
}>('core.pluginEntry');
const file = binding<{
  (io: Host, op: 'list', dir: Directory, id: undefined, store: Store): ReturnType<typeof API.listPluginDirFiles>;
  (io: Host, op: 'read', dir: Directory, id: string): ReturnType<typeof API.readPluginDirFile>;
  (io: Host, op: 'delete', dir: Directory, id: string): void;
  (io: Host, op: 'write', dir: Directory, input: API.PluginFileInput | null | undefined, store: undefined, overwrite?: boolean): void;
  (io: Host, op: 'switch', dir: Directory, id: string, store: Store, enabled: boolean): Switch;
}>('core.pluginFile');

export const encodePluginId: typeof API.encodePluginId = (prefix, raw) => Buffer.from(`${prefix}:${raw}`).toString('base64url');
export const decodePluginId: typeof API.decodePluginId = id => value(host, 'decode', Buffer.from(id, 'base64url').toString('utf8'));
export const parsePluginRaw: typeof API.parsePluginRaw = raw => value(host, 'parse', raw);
export const serializePluginEntry: typeof API.serializePluginEntry = input => value(host, 'serialize', input);

function globals({ paths, userConfig, userOverrideConfig }: OpenCodeConfigLayers) {
  const rows: Source[] = [{ filePath: paths.userPath, config: userConfig, scope: 'user' }];
  if (paths.userOverridePath) rows.push({ filePath: paths.userOverridePath, config: userOverrideConfig, scope: 'user' });
  return rows;
}
function sources(layers: OpenCodeConfigLayers, directory: Directory) {
  const rows = globals(layers);
  const custom = layers.paths.customPath;
  if (custom) rows.push({ filePath: custom, config: layers.customConfig, scope: 'user' });
  const used = new Set(rows.map(row => canonicalPluginPath(row.filePath)));
  const project = getProjectConfigCandidates(directory);
  for (const filePath of getFolderConfigPaths(directory)) {
    if (used.has(canonicalPluginPath(filePath))) continue;
    rows.push({ filePath, config: readConfigLayer(filePath).config, scope: project.includes(filePath) ? 'project' : 'user' });
  }
  return rows;
}
function ahead(dir: Directory, layers = readConfigLayers(dir)) {
  return layers.paths.customPath ? sources(layers, dir).map(row => row.config) : [layers.userConfig, layers.userOverrideConfig];
}
function projectFolder(dir: Directory) {
  if (!dir) throw Object.assign(new Error('Project scope requires working directory'), { code: 'INVALID_SCOPE' });
  return path.join(dir, '.opencode');
}
function syncFiles(directory: string) {
  const rows: SyncSource[] = [];
  for (const name of ['opencode.json', 'opencode.jsonc']) {
    const filePath = path.join(directory, name);
    const stat = fs.lstatSync(filePath, { throwIfNoEntry: false });
    if (!stat) continue;
    if (!stat.isFile()) throw new Error('OpenCode configuration is not a regular file');
    rows.push({ filePath, config: readConfigFile(filePath) });
  }
  return rows;
}
const host = {
  nul: '\0', filename: /^[a-z0-9][a-z0-9-_.]*\.(js|ts|mjs|cjs)$/,
  globals, sources, ahead, getLayerError, readConfigLayers, writeConfig, encodePluginId, decodePluginId,
  isPluginControlSpec, parsedKindForSpec, isPluginDenialOverridden, pluginPolicyResource, pluginSwitchState,
  readPluginList, toPluginEntity, fromPluginEntity, toLoadablePluginSpec, resolveLocalPluginPath,
  canonicalPluginPath, isExistingPluginFileName, pluginDirEntryKind,
  clone: (options: JsonObject) => ({ ...options }),
  clearLegacy(config: OpenCodeConfigLayer) { delete config[PLUGIN_SECTION.v1]; },
  clear(config: OpenCodeConfigLayer) { delete config[PLUGIN_SECTION.v2]; },
  migrate(raw: JsonValue): JsonValue {
    try { return serializePluginEntry(parsePluginRaw(raw)); } catch { return raw; }
  },
  switches: (store: Store, dir: Directory, layers: OpenCodeConfigLayers) =>
    store ? { read: store.read(), ahead: ahead(dir, layers) } : null,
  createTarget(layers: OpenCodeConfigLayers, scope: API.PluginScope, dir: Directory): SyncSource {
    if (scope === 'user') return layers.paths.customPath
      ? { filePath: layers.paths.customPath, config: layers.customConfig }
      : { filePath: layers.paths.userPath, config: layers.userConfig };
    const folder = projectFolder(dir);
    fs.mkdirSync(folder, { recursive: true });
    const filePath = path.join(folder, 'opencode.json');
    return { filePath, config: fs.existsSync(filePath) ? readConfigFile(filePath) : {} };
  },
  folder: (scope: API.PluginScope, dir: Directory, legacy: boolean) =>
    path.join(scope === 'project' ? projectFolder(dir) : OPENCODE_CONFIG_DIR, legacy ? 'plugin' : 'plugins'),
  scan: (folder: string) => fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : [],
  join: path.join, unlink: fs.unlinkSync, exists: fs.existsSync,
  read: (name: string) => fs.readFileSync(name, 'utf8'),
  write(folder: string, name: string, payload: API.PluginFileInput['content']) {
    fs.mkdirSync(folder, { recursive: true });
    const bytes = payload ?? '';
    if (isString(bytes)) fs.writeFileSync(name, bytes, 'utf8');
    else if (ArrayBuffer.isView(bytes)) fs.writeFileSync(name, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    else throw new TypeError('Plugin file content must be text or bytes');
  },
};

export const readSyncPluginEntries: typeof API.readSyncPluginEntries = dir => sync(host, syncFiles(dir));
export const importSyncPluginEntry: typeof API.importSyncPluginEntry = (dir, spec, mutate) =>
  sync(host, syncFiles(dir), spec, mutate, { filePath: path.join(dir, 'opencode.json'), config: {} });
export const readGlobalPluginEntries: typeof API.readGlobalPluginEntries = (layers = readConfigLayers(null)) => globalEntry(host, 'list', undefined, layers);
export const addGlobalPluginEntry: typeof API.addGlobalPluginEntry = dir => globalEntry(host, 'add', dir);
export const removeGlobalPluginEntry: typeof API.removeGlobalPluginEntry = dir => globalEntry(host, 'remove', dir);
export const listPluginEntries: typeof API.listPluginEntries = (dir, store) => entry(host, 'list', dir, undefined, store);
export const getPluginEntry: typeof API.getPluginEntry = (id, dir, store) => entry(host, 'list', dir, id, store);
export const createPluginEntry: typeof API.createPluginEntry = (input, dir) => entry(host, 'create', dir, input);
export const updatePluginEntry: typeof API.updatePluginEntry = (id, updates, dir, paired = false) => entry(host, 'update', dir, id, undefined, updates, paired);
export const deletePluginEntry: typeof API.deletePluginEntry = (id, dir) => entry(host, 'delete', dir, id);
export const setPluginEntryEnabled: typeof API.setPluginEntryEnabled = (id, enabled, dir, store) => entry(host, 'switch', dir, id, store, enabled);
export const listPluginDirFiles: typeof API.listPluginDirFiles = (dir, store) => file(host, 'list', dir, undefined, store);
export const readPluginDirFile: typeof API.readPluginDirFile = (id, dir) => file(host, 'read', dir, id);
export const deletePluginDirFile: typeof API.deletePluginDirFile = (id, dir) => file(host, 'delete', dir, id);
export const writePluginDirFile: typeof API.writePluginDirFile = (input, dir, options = {}) => file(host, 'write', dir, input, undefined, options.overwrite);
export const setPluginFileEnabled: typeof API.setPluginFileEnabled = (id, enabled, dir, store) => file(host, 'switch', dir, id, store, enabled);
