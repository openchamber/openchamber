import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/agents.js';
import * as config from './config-files.js';
import * as markdown from './markdown-files.js';
import * as codec from './config-v2.js';
import * as overrides from './agent-override.js';
import { declaredAgentName, fileDefinesAgent, findAgentFile, listAgentFiles } from './agent-files.js';

const cache = (): API.AgentLookupCache => ({ userAgentIndexByName: new Map(), userAgentIndexReady: false });
const folders = (root: string) => ['agents', 'agent', 'modes', 'mode'].map(part => join(root, part));
const user = folders(config.OPENCODE_CONFIG_DIR);
const project = (dir: string | null) => dir ? config.getAncestors(dir, config.findWorktreeRoot(dir) || resolve(dir))
  .flatMap(base => folders(join(base, '.opencode'))) : [];
const files = (dir: string | null) => [...user, ...project(dir)].flatMap(folder => listAgentFiles(folder));
function locate(name: string, dir: string | null, index = cache(), local = false) {
  if (local) {
    const path = dir ? findAgentFile(project(dir), name) ?? join(dir, '.opencode', 'agents', `${name}.md`) : null;
    return { exists: path !== null && fileDefinesAgent(path, name), path };
  }
  if (!index.userAgentIndexReady) {
    index.userAgentIndexReady = true;
    for (const file of files(null)) {
      if (!index.userAgentIndexByName.has(file.id)) index.userAgentIndexByName.set(file.id, file.path);
    }
  }
  const path = index.userAgentIndexByName.get(name) ?? join(config.AGENT_DIR, `${name}.md`);
  return { exists: fileDefinesAgent(path, name), path };
}
const io = {
  ...config, ...markdown, ...codec, ...overrides, locate, existsSync, unlinkSync, declaredAgentName, cache, files, basename,
  decode: codec.toAgentEntity, legacy: codec.isLegacyAgentFrontmatter,
  sortedNames: (names: string[]) => [...new Set(names)].sort((a, b) => a.localeCompare(b)),
  mode: (name: string, dir: string | null) => overrides.builtInModeUnderOverride(name,
    () => [...project(dir), ...user], () => config.readConfigLayers(dir)),
  writeMarkdown<T>(path: string, entity: T) {
    const { fields, system } = codec.fromAgentEntity(entity);
    const name = declaredAgentName(path);
    mkdirSync(dirname(path), { recursive: true });
    markdown.writeMdFile(path, name === null ? fields : { name, ...fields }, system);
  },
};
const entity = binding<<T>(ports: typeof io, section: 'agents', op: string, ...args: unknown[]) => T>('config.entity');
export const getAgentConfig: typeof API.getAgentConfig = (name, dir, index = cache()) => entity(io, 'agents', 'read', name, dir, index);
export const getAgentSources: typeof API.getAgentSources = (name, dir, index = cache()) => entity(io, 'agents', 'sources', name, dir, index);
export const getAgentPermissions: typeof API.getAgentPermissions = (name, dir, index = cache()) => entity(io, 'agents', 'permissions', name, dir, index);
export const listDisabledAgents: typeof API.listDisabledAgents = dir => entity(io, 'agents', 'disabled', undefined, dir);
export const createAgent: typeof API.createAgent = (name, value, dir, scope) => entity(io, 'agents', 'create', name, dir, value, scope);
export const updateAgent: typeof API.updateAgent = (name, value, dir, guard = {}) => entity(io, 'agents', 'update', name, dir, value, guard);
export const deleteAgent: typeof API.deleteAgent = (name, dir, scope) => entity(io, 'agents', 'delete', name, dir, scope);
