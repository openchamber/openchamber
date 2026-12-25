import fs from 'fs';
import path from 'path';
import {
  getAncestors,
  findWorktreeRoot,
  CONFIG_FILE,
  AGENT_DIR,
  OPENCODE_CONFIG_DIR,
  AGENT_SCOPE,
  ensureDirs,
  readConfigLayers,
  writeConfig,
  getJsonEntrySource,
} from './config-files.js';
import {
  parseMdFile,
  writeMdFile,
  isPromptFileReference,
  resolvePromptFilePath,
  writePromptFile,
} from './markdown-files.js';
import {
  toAgentEntity,
  fromAgentEntity,
  isLegacyAgentFrontmatter,
  writeSectionEntry,
  deleteSectionEntry,
  effectiveAgentRules,
  readGlobalPermissionRules,
  normalizePermissionRules,
  parseModelSelection,
  formatModelSelection,
  isRecord,
} from './config-v2.js';
import type { AgentEntity } from './config-v2.js';
import type { AgentMode } from './config-v2-contracts.js';
import { declaredAgentName, fileDefinesAgent, findAgentFile, listAgentFiles } from './agent-files.js';
import {
  NO_OVERRIDE_REVISION,
  builtInModeUnderOverride,
  changedOverride,
  jsonRevision,
  markdownRevision,
  planAgentWrite,
  removedOverride,
  type AgentWriteGuard,
} from './agent-override.js';
import type { JsonValue } from '../shared/json-values.js';

export type AgentScope = 'user' | 'project';
export interface AgentLookupCache {
  userAgentIndexByName: Map<string, string>;
  userAgentLookupByName: Map<string, string | null>;
  userAgentIndexReady: boolean;
}
interface AgentMutation {
  [key: string]: AgentEntity[keyof AgentEntity] | JsonValue;
}
export type AgentConfig = { revision: string; builtInMode: AgentMode | undefined } & ({
  source: 'md';
  scope: AgentScope;
  path: string;
  legacy: boolean;
  config: AgentEntity;
} | {
  source: 'json';
  scope: AgentScope;
  path: string | null;
  legacy: boolean;
  config: AgentEntity;
} | {
  source: 'none';
  scope: null;
  path: null;
  legacy: false;
  config: AgentEntity;
});
export interface DisabledAgent {
  name: string;
  scope: AgentScope | null;
  path: string | null;
  description?: string;
}

const USER_AGENT_DIRS = ['agents', 'agent', 'modes', 'mode'].map((name) => path.join(OPENCODE_CONFIG_DIR, name));
const PROJECT_AGENT_DIR_NAMES = ['agents', 'agent', 'modes', 'mode'];

function ensureProjectAgentDir(workingDirectory: string) {
  const projectAgentDir = path.join(workingDirectory, '.opencode', 'agents');
  if (!fs.existsSync(projectAgentDir)) {
    fs.mkdirSync(projectAgentDir, { recursive: true });
  }
  return projectAgentDir;
}

function projectAgentDirs(workingDirectory: string) {
  const worktreeRoot = findWorktreeRoot(workingDirectory) || path.resolve(workingDirectory);
  return getAncestors(workingDirectory, worktreeRoot)
    .flatMap((base) => PROJECT_AGENT_DIR_NAMES.map((dirName) => path.join(base, '.opencode', dirName)));
}

function getProjectAgentPath(workingDirectory: string, agentName: string) {
  return findAgentFile(projectAgentDirs(workingDirectory), agentName)
    ?? path.join(workingDirectory, '.opencode', 'agents', `${agentName}.md`);
}

function createAgentLookupCache(): AgentLookupCache {
  return {
    userAgentIndexByName: new Map(),
    userAgentLookupByName: new Map(),
    userAgentIndexReady: false,
  };
}

function buildUserAgentIndex(cache: AgentLookupCache) {
  if (cache.userAgentIndexReady) return;
  cache.userAgentIndexReady = true;

  for (const file of USER_AGENT_DIRS.flatMap((dir) => listAgentFiles(dir))) {
    if (!cache.userAgentIndexByName.has(file.id)) cache.userAgentIndexByName.set(file.id, file.path);
  }
}

function getIndexedUserAgentPath(agentName: string, cache: AgentLookupCache) {
  if (cache.userAgentLookupByName.has(agentName)) {
    return cache.userAgentLookupByName.get(agentName);
  }

  buildUserAgentIndex(cache);
  const found = cache.userAgentIndexByName.get(agentName) || null;
  cache.userAgentLookupByName.set(agentName, found);
  return found;
}

function getUserAgentPath(agentName: string, lookupCache: AgentLookupCache | null = null) {
  return getIndexedUserAgentPath(agentName, lookupCache || createAgentLookupCache())
    ?? path.join(AGENT_DIR, `${agentName}.md`);
}

function getAgentScope(agentName: string, workingDirectory: string | null, lookupCache: AgentLookupCache | null = null) {
  if (workingDirectory) {
    const projectPath = getProjectAgentPath(workingDirectory, agentName);
    if (fileDefinesAgent(projectPath, agentName)) {
      return { scope: AGENT_SCOPE.PROJECT, path: projectPath };
    }
  }

  const userPath = getUserAgentPath(agentName, lookupCache);
  if (fileDefinesAgent(userPath, agentName)) {
    return { scope: AGENT_SCOPE.USER, path: userPath };
  }

  return { scope: null, path: null };
}

function getAgentWritePath(agentName: string, workingDirectory: string | null, requestedScope: AgentScope, lookupCache: AgentLookupCache | null = null) {
  const existing = getAgentScope(agentName, workingDirectory, lookupCache);
  if (existing.path) {
    return existing;
  }

  const scope = requestedScope || AGENT_SCOPE.USER;
  if (scope === AGENT_SCOPE.PROJECT && workingDirectory) {
    return {
      scope: AGENT_SCOPE.PROJECT,
      path: getProjectAgentPath(workingDirectory, agentName),
    };
  }

  return {
    scope: AGENT_SCOPE.USER,
    path: getUserAgentPath(agentName, lookupCache),
  };
}


function readMdAgent(mdPath: string) {
  const { frontmatter, body } = parseMdFile(mdPath);
  return {
    entity: toAgentEntity(frontmatter, body),
    frontmatter,
    body,
    legacy: isLegacyAgentFrontmatter(frontmatter),
  };
}

function getAgentSources(agentName: string, workingDirectory: string | null, lookupCache = createAgentLookupCache()) {
  const projectPath = workingDirectory ? getProjectAgentPath(workingDirectory, agentName) : null;
  const projectExists = projectPath !== null && fileDefinesAgent(projectPath, agentName);

  const userPath = getUserAgentPath(agentName, lookupCache);
  const userExists = fileDefinesAgent(userPath, agentName);

  const mdPath = projectExists ? projectPath : (userExists ? userPath : null);
  const mdExists = Boolean(mdPath);
  const mdScope = projectExists ? AGENT_SCOPE.PROJECT : (userExists ? AGENT_SCOPE.USER : null);

  const layers = readConfigLayers(workingDirectory);
  const jsonSource = getJsonEntrySource(layers, 'agents', agentName);
  const jsonPath = jsonSource.path || layers.paths.customPath || layers.paths.projectPath || layers.paths.userPath;
  const jsonScope = jsonSource.path === layers.paths.projectPath ? AGENT_SCOPE.PROJECT : AGENT_SCOPE.USER;

  const sources = {
    md: {
      exists: mdExists,
      path: mdPath,
      scope: mdScope,
      legacy: false,
      fields: new Array<string>(),
    },
    json: {
      exists: jsonSource.exists,
      path: jsonPath,
      scope: jsonSource.exists ? jsonScope : null,
      sectionKey: jsonSource.sectionKey,
      legacy: Boolean(jsonSource.legacy),
      fields: new Array<string>(),
    },
    projectMd: {
      exists: projectExists,
      path: projectPath,
    },
    userMd: {
      exists: userExists,
      path: userPath,
    },
  };

  if (mdPath !== null) {
    const md = readMdAgent(mdPath);
    sources.md.legacy = md.legacy;
    sources.md.fields = Object.keys(md.entity);
  }

  if (jsonSource.exists) {
    sources.json.fields = Object.keys(toAgentEntity(jsonSource.section));
  }

  return sources;
}

function getAgentConfig(agentName: string, workingDirectory: string | null, lookupCache = createAgentLookupCache()): AgentConfig {
  const projectPath = workingDirectory ? getProjectAgentPath(workingDirectory, agentName) : null;
  const projectExists = projectPath !== null && fileDefinesAgent(projectPath, agentName);

  const userPath = getUserAgentPath(agentName, lookupCache);
  const userExists = fileDefinesAgent(userPath, agentName);

  const builtInMode = builtInModeUnderOverride(
    agentName,
    () => [...(workingDirectory ? projectAgentDirs(workingDirectory) : []), ...USER_AGENT_DIRS],
    () => readConfigLayers(workingDirectory),
  );

  if (projectExists || userExists) {
    const mdPath = projectExists ? projectPath : userPath;
    const md = readMdAgent(mdPath);
    return {
      revision: markdownRevision(mdPath),
      builtInMode,
      source: 'md',
      scope: projectExists ? AGENT_SCOPE.PROJECT : AGENT_SCOPE.USER,
      path: mdPath,
      legacy: md.legacy,
      config: md.entity,
    };
  }

  const layers = readConfigLayers(workingDirectory);
  const jsonSource = getJsonEntrySource(layers, 'agents', agentName);

  if (jsonSource.exists) {
    const scope = jsonSource.path === layers.paths.projectPath ? AGENT_SCOPE.PROJECT : AGENT_SCOPE.USER;
    return {
      revision: jsonRevision(jsonSource.path, jsonSource.section),
      builtInMode,
      source: 'json',
      scope,
      path: jsonSource.path,
      legacy: Boolean(jsonSource.legacy),
      config: toAgentEntity(jsonSource.section),
    };
  }

  return {
    revision: NO_OVERRIDE_REVISION,
    builtInMode,
    source: 'none',
    scope: null,
    path: null,
    legacy: false,
    config: {},
  };
}

function getAgentPermissions(agentName: string, workingDirectory: string | null, lookupCache = createAgentLookupCache()) {
  const layers = readConfigLayers(workingDirectory);
  const global = [
    ...readGlobalPermissionRules(layers.userConfig),
    ...readGlobalPermissionRules(layers.userOverrideConfig),
    ...readGlobalPermissionRules(layers.projectConfig),
    ...readGlobalPermissionRules(layers.customConfig),
  ];
  const agent = getAgentConfig(agentName, workingDirectory, lookupCache);
  return {
    global,
    agent: agent.config.permissions ?? [],
    effective: effectiveAgentRules(global, agent.config.permissions ?? []),
    source: agent.source,
    path: agent.path,
    revision: agent.revision,
  };
}


function writeAgentMd(targetPath: string, entity: AgentEntity | JsonValue) {
  const { fields, system } = fromAgentEntity(entity);
  const name = declaredAgentName(targetPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  writeMdFile(targetPath, name === null ? fields : { name, ...fields }, system);
}

function createAgent(agentName: string, config: JsonValue, workingDirectory: string | null, scope?: AgentScope) {
  ensureDirs();
  const lookupCache = createAgentLookupCache();

  const projectPath = workingDirectory ? getProjectAgentPath(workingDirectory, agentName) : null;
  const userPath = getUserAgentPath(agentName, lookupCache);

  if (projectPath && fs.existsSync(projectPath)) {
    throw new Error(`Agent ${agentName} already exists as project-level .md file`);
  }

  if (fs.existsSync(userPath)) {
    throw new Error(`Agent ${agentName} already exists as user-level .md file`);
  }

  const layers = readConfigLayers(workingDirectory);
  if (getJsonEntrySource(layers, 'agents', agentName).exists) {
    throw new Error(`Agent ${agentName} already exists in opencode.json`);
  }

  let targetPath;
  let targetScope;

  if (scope === AGENT_SCOPE.PROJECT && workingDirectory && projectPath) {
    ensureProjectAgentDir(workingDirectory);
    targetPath = projectPath;
    targetScope = AGENT_SCOPE.PROJECT;
  } else {
    targetPath = userPath;
    targetScope = AGENT_SCOPE.USER;
  }

  const { scope: _ignoredScope, ...entity } = isRecord(config) ? config : {};
  writeAgentMd(targetPath, entity);
  console.log(`Created new agent: ${agentName} (scope: ${targetScope}, path: ${targetPath})`);
  return { scope: targetScope, path: targetPath };
}

const AGENT_REQUEST_BODY_FIELDS = ['temperature', 'top_p'];

function deleteRequestBodyField(entity: AgentMutation, key: string) {
  if (!isRecord(entity.request) || !isRecord(entity.request.body)) return;
  delete entity.request.body[key];
  if (Object.keys(entity.request.body).length === 0) delete entity.request.body;
  if (Object.keys(entity.request).length === 0) delete entity.request;
}

function stripModelVariant(entity: AgentMutation) {
  const parsed = parseModelSelection(entity.model);
  if (!parsed) return;
  const stripped = formatModelSelection({ providerID: parsed.providerID, modelID: parsed.modelID });
  if (stripped) entity.model = stripped;
}

function deleteAgentField(entity: AgentMutation, field: string) {
  if (field === 'permission' || field === 'permissions') {
    delete entity.permissions;
    return;
  }
  if (field === 'variant') {
    stripModelVariant(entity);
    return;
  }
  if (AGENT_REQUEST_BODY_FIELDS.includes(field)) {
    deleteRequestBodyField(entity, field);
    return;
  }
  delete entity[field === 'prompt' ? 'system' : field];
}

function applyAgentUpdates(entity: AgentEntity, updates: JsonValue) {
  const next: AgentMutation = { ...entity };
  if (isRecord(next.request)) {
    const request: AgentMutation = { ...next.request };
    if (isRecord(request.body)) request.body = { ...request.body };
    if (isRecord(request.headers)) request.headers = { ...request.headers };
    next.request = request;
  }
  for (const [field, value] of Object.entries(isRecord(updates) ? updates : {})) {
    if (field === 'scope' || value === undefined) continue;
    if (value === null) {
      deleteAgentField(next, field);
      continue;
    }
    if (field === 'permission' || field === 'permissions') {
      const rules = normalizePermissionRules(value);
      if (rules.length === 0) delete next.permissions;
      else next.permissions = rules;
      continue;
    }
    next[field === 'prompt' ? 'system' : field] = value;
  }
  return toAgentEntity(next);
}

const hasPromptFields = (value: unknown): value is { system?: unknown; prompt?: unknown } => value != null;

function updateAgent(agentName: string, updates: JsonValue, workingDirectory: string | null, guard: AgentWriteGuard = {}) {
  ensureDirs();
  const lookupCache = createAgentLookupCache();

  const current = getAgentConfig(agentName, workingDirectory, lookupCache);
  const entity = applyAgentUpdates(current.config, updates);
  const plan = planAgentWrite(entity, current.revision, guard);
  if (current.source !== 'none' && plan === 'conflict') return changedOverride;
  const written = () => ({
    revision: guard.overrideRevision === current.revision ? getAgentConfig(agentName, workingDirectory).revision : null,
  });

  if (current.source === 'md') {
    if (plan === 'remove') {
      fs.unlinkSync(current.path);
      console.log(`Removed empty agent override: ${agentName} (md: ${current.path})`);
      return removedOverride;
    }
    writeAgentMd(current.path, entity);
    console.log(`Updated agent: ${agentName} (md: ${current.path})`);
    return { source: 'md', scope: current.scope, path: current.path, ...written() };
  }

  if (current.source === 'json') {
    const layers = readConfigLayers(workingDirectory);
    const jsonSource = getJsonEntrySource(layers, 'agents', agentName);
    const config = jsonSource.config || {};
    const section = hasPromptFields(jsonSource.section) ? jsonSource.section : undefined;
    const rawSystem = section?.system ?? section?.prompt;
    if (isPromptFileReference(rawSystem)) {
      const promptFilePath = resolvePromptFilePath(rawSystem);
      if (!promptFilePath) {
        throw new Error(`Invalid prompt file reference for agent ${agentName}`);
      }
      if (entity.system !== current.config.system) {
        writePromptFile(promptFilePath, entity.system ?? '');
      }
      entity.system = rawSystem;
    }
    if (plan === 'remove' && !isPromptFileReference(rawSystem)) {
      const targetPath = jsonSource.path || CONFIG_FILE;
      if (deleteSectionEntry(config, 'agents', agentName)) {
        writeConfig(config, targetPath);
        console.log(`Removed empty agent override: ${agentName} (json: ${targetPath})`);
      }
      return removedOverride;
    }
    writeSectionEntry(config, 'agents', agentName, entity);
    const targetPath = jsonSource.path || CONFIG_FILE;
    writeConfig(config, targetPath);
    console.log(`Updated agent: ${agentName} (json: ${targetPath})`);
    return { source: 'json', scope: current.scope, path: targetPath, ...written() };
  }

  if (Object.keys(entity).length === 0) return removedOverride;

  const { scope, path: targetPath } = getAgentWritePath(agentName, workingDirectory, AGENT_SCOPE.USER, lookupCache);
  if (fs.existsSync(targetPath)) {
    throw new Error(`${targetPath} defines another agent: ${declaredAgentName(targetPath)}`);
  }
  writeAgentMd(targetPath, entity);
  console.log(`Created agent override: ${agentName} (scope: ${scope}, path: ${targetPath})`);
  return { source: 'md', scope, path: targetPath, ...written() };
}

function deleteAgent(agentName: string, workingDirectory: string | null, scope?: AgentScope) {
  const lookupCache = createAgentLookupCache();
  const requestedScope = scope === AGENT_SCOPE.PROJECT || scope === AGENT_SCOPE.USER ? scope : null;

  if ((!requestedScope || requestedScope === AGENT_SCOPE.PROJECT) && workingDirectory) {
    const projectPath = getProjectAgentPath(workingDirectory, agentName);
    if (fileDefinesAgent(projectPath, agentName)) {
      fs.unlinkSync(projectPath);
      console.log(`Deleted project-level agent .md file: ${projectPath}`);
      return;
    }
  }

  if (!requestedScope || requestedScope === AGENT_SCOPE.USER) {
    const userPath = getUserAgentPath(agentName, lookupCache);
    if (fileDefinesAgent(userPath, agentName)) {
      fs.unlinkSync(userPath);
      console.log(`Deleted user-level agent .md file: ${userPath}`);
      return;
    }
  }

  const layers = readConfigLayers(workingDirectory);

  if (requestedScope === AGENT_SCOPE.PROJECT) {
    if (layers.paths.projectPath && deleteSectionEntry(layers.projectConfig, 'agents', agentName)) {
      writeConfig(layers.projectConfig, layers.paths.projectPath);
      console.log(`Removed project-level agent from opencode.json: ${agentName}`);
      return;
    }
    throw new Error(`Project agent ${agentName} not found`);
  }

  if (requestedScope === AGENT_SCOPE.USER) {
    const userJsonPath = layers.paths.customPath || layers.paths.userPath;
    const userJsonConfig = layers.paths.customPath ? layers.customConfig : layers.userConfig;
    if (userJsonPath && deleteSectionEntry(userJsonConfig, 'agents', agentName)) {
      writeConfig(userJsonConfig, userJsonPath);
      console.log(`Removed user-level agent from opencode.json: ${agentName}`);
      return;
    }
    throw new Error(`User agent ${agentName} not found`);
  }

  const jsonSource = getJsonEntrySource(layers, 'agents', agentName);
  if (jsonSource.exists && jsonSource.config && jsonSource.path
    && deleteSectionEntry(jsonSource.config, 'agents', agentName)) {
    writeConfig(jsonSource.config, jsonSource.path);
    console.log(`Removed agent from opencode.json: ${agentName}`);
    return;
  }

  throw new Error(`Agent ${agentName} is built-in or not deletable`);
}


function listDisabledAgents(workingDirectory: string | null) {
  const lookupCache = createAgentLookupCache();
  const names = new Set<string>();

  const dirs = [...USER_AGENT_DIRS, ...(workingDirectory ? projectAgentDirs(workingDirectory) : [])];
  for (const file of dirs.flatMap((dir) => listAgentFiles(dir))) {
    if (readMdAgent(file.path).entity.disabled === true) names.add(file.id);
  }

  const { mergedConfig } = readConfigLayers(workingDirectory);
  for (const sectionKey of ['agents', 'agent', 'mode']) {
    const section = mergedConfig?.[sectionKey];
    if (isRecord(section)) for (const name of Object.keys(section)) names.add(name);
  }

  const disabled = [];
  for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
    const entry = getAgentConfig(name, workingDirectory, lookupCache);
    if (entry.config.disabled !== true) continue;
    const item: DisabledAgent = {
      name,
      scope: entry.scope,
      path: entry.path,
    };
    if (entry.config.description !== undefined) item.description = entry.config.description;
    disabled.push(item);
  }
  return disabled;
}

export {
  listDisabledAgents,
  getAgentSources,
  getAgentConfig,
  getAgentPermissions,
  createAgent,
  updateAgent,
  deleteAgent,
};
