import fs from 'node:fs';
import path from 'node:path';
import { binding } from '../../native.js';
import {
  CONFIG_FILE, AGENT_SCOPE, readConfigLayers, getJsonWriteTarget, getLayerError, getFolderConfigPaths,
  readConfigFile, readConfigLayer, patchConfig, type OpenCodeConfigLayer,
} from './config-files.js';
import { readLayeredMcpEntries, readMcpEntries, toMcpEntity, writeMcpEntry, deleteMcpEntry } from './config-v2.js';
import type * as API from '../../../contracts/lib/opencode/mcp.js';

function sources(directory: string | null) {
  const layers = readConfigLayers(directory);
  const required = (path: string, config: OpenCodeConfigLayer) => ({ path, config, required: true, error: getLayerError(layers, path) });
  const { userPath, userOverridePath, customPath } = layers.paths;
  return [
    required(userPath, layers.userConfig),
    ...(userOverridePath ? [required(userOverridePath, layers.userOverrideConfig)] : []),
    ...(customPath ? [required(customPath, layers.customConfig)] : []),
    ...getFolderConfigPaths(directory).map(path => ({ path, required: false, ...readConfigLayer(path) })),
  ];
}
type Layers = ReturnType<typeof sources>;
const find = binding<(layers: Layers, name: string, read: typeof readMcpEntries, convert: typeof toMcpEntity) =>
  (Layers[number] & { entry: NonNullable<ReturnType<typeof API.getMcpConfig>>; existing: ReturnType<typeof toMcpEntity> }) | null>('core.mcpLayer');
const lookup = (name: string, directory: string | null) => find(sources(directory), name, readMcpEntries, toMcpEntity);
export const getMcpConfig: typeof API.getMcpConfig = (name, directory) => lookup(name, directory)?.entry ?? null;
export const listMcpConfigs: typeof API.listMcpConfigs = directory => {
  const layers = sources(directory);
  const entries = readLayeredMcpEntries(layers.map(layer => layer.config));
  return Array.from(entries.keys(), name => {
    const source = find(layers, name, readMcpEntries, toMcpEntity);
    if (!source) throw new TypeError("Cannot read properties of null (reading 'section')");
    return source.entry;
  });
};
function save(target: { config: OpenCodeConfigLayer; path: string }, operation: string, name: string) {
  patchConfig(target.path, () => ({ patch: { mcp: target.config.mcp }, result: undefined }), true);
  console.log(`${operation} MCP server config: ${name}${operation === 'Created' ? '' : ` (${target.path})`}`);
  return { path: target.path };
}
function fields(input: OpenCodeConfigLayer | undefined | null) {
  const { name: _name, scope: _scope, ...rest } = input ?? {};
  return rest;
}
export const createMcpConfig: typeof API.createMcpConfig = (name, input, directory, scope) => {
  if (typeof name !== 'string' || !name) throw new Error('MCP server name is required');
  if (!/^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/.test(name)) throw new Error('MCP server name must be lowercase alphanumeric with hyphens/underscores');
  if (lookup(name, directory)) throw new Error(`MCP server "${name}" already exists`);
  const layers = readConfigLayers(directory);
  let file: string;
  let config: OpenCodeConfigLayer;
  if (scope === AGENT_SCOPE.PROJECT) {
    if (!directory) throw new Error('Project scope requires working directory');
    file = path.join(directory, '.opencode', 'opencode.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    config = fs.existsSync(file) ? readConfigFile(file) : {};
  } else {
    const target = getJsonWriteTarget(layers, AGENT_SCOPE.USER);
    file = target.path || CONFIG_FILE;
    config = target.config || {};
  }
  writeMcpEntry(config, name, toMcpEntity(fields(input)));
  return save({ path: file, config }, 'Created', name);
};
export const updateMcpConfig: typeof API.updateMcpConfig = (name, updates, directory) => {
  const source = lookup(name, directory);
  if (!source) throw new Error(`MCP server "${name}" not found`);
  writeMcpEntry(source.config, name, toMcpEntity({ ...source.existing, ...fields(updates) }));
  return save(source, 'Updated', name);
};
export const deleteMcpConfig: typeof API.deleteMcpConfig = (name, directory) => {
  const source = lookup(name, directory);
  if (!source || !deleteMcpEntry(source.config, name)) throw new Error(`MCP server "${name}" not found`);
  return save(source, 'Deleted', name);
};
