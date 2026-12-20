
import { asNonEmptyString } from '../shared/guards.js';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseMdFile, writeMdFile } from '../opencode/markdown-files.js';
import { getAncestors, findWorktreeRoot, realPathOrResolved } from '../opencode/config-files.js';
import { MAX_TASK_CHECK_LENGTH, MAX_TASK_NAME_LENGTH } from '../projects/task-text-limits.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { isBoolean, isString } from '../shared/object-guards.js';
import type { JsonObject } from '../shared/json-values.js';
import { approvePersonalLoop, personalLoopNeedsApproval, personalLoopWasImported } from './personal-loop-files.js';

export interface LoopDefinition {
  name: string;
  enabled: boolean;
  schedule: { kind: 'cron'; cron: string; timezone?: string };
  execution: { prompt: string; providerID: string; modelID: string; agent?: string; check?: string };
}

export interface LoopFile {
  filePath: string;
  scope: 'user' | 'project';
}

export interface DiscoveredLoop extends LoopFile {
  definition: LoopDefinition | null;
  fingerprint?: string;
  accountImportId?: string;
  held?: boolean;
}

const isLoopFrontmatter = (value: unknown): value is {
  name?: unknown;
  schedule?: unknown;
  model?: unknown;
  timezone?: unknown;
  agent?: unknown;
  check?: unknown;
  enabled?: unknown;
} => Boolean(value && typeof value === 'object');

const LOOP_DIR_NAME = 'loops';
const USER_LOOP_ROOT = () => path.join(os.homedir(), '.agents', LOOP_DIR_NAME);
const isInUserLoopRoot = (filePath: string) => realPathOrResolved(path.dirname(filePath)) === realPathOrResolved(USER_LOOP_ROOT());

const splitProviderModel = (value: string | null) => {
  const raw = value;
  if (!raw) {
    return null;
  }
  const separator = raw.indexOf('/');
  if (separator <= 0 || separator === raw.length - 1) {
    return null;
  }
  return {
    providerId: raw.slice(0, separator).trim(),
    modelId: raw.slice(separator + 1).trim(),
  };
};

export const parseLoopDefinition = (filePath: string): LoopDefinition | null => {
  let parsed;
  try {
    parsed = parseMdFile(filePath);
  } catch (error) {
    console.warn(`[loops] skipped malformed loop file ${filePath}:`, controlErrorFields(error)?.message ?? error);
    return null;
  }

  const frontmatter = isLoopFrontmatter(parsed.frontmatter)
    ? parsed.frontmatter
    : {};
  const name = asNonEmptyString(frontmatter.name);
  if (!name) {
    console.warn(`[loops] skipped ${filePath}: frontmatter "name" is required`);
    return null;
  }
  if (name.length > MAX_TASK_NAME_LENGTH) {
    console.warn(`[loops] skipped ${filePath}: frontmatter "name" exceeds ${MAX_TASK_NAME_LENGTH} characters`);
    return null;
  }

  const cron = asNonEmptyString(frontmatter.schedule);
  if (!cron) {
    console.warn(`[loops] skipped ${filePath}: frontmatter "schedule" (cron expression) is required`);
    return null;
  }

  const prompt = asNonEmptyString(parsed.body);
  if (!prompt) {
    console.warn(`[loops] skipped ${filePath}: markdown body (the execution prompt) is required`);
    return null;
  }

  const providerModel = splitProviderModel(asNonEmptyString(frontmatter.model));
  if (!providerModel) {
    console.warn(`[loops] skipped ${filePath}: frontmatter "model" must be "provider/model"`);
    return null;
  }

  if (frontmatter.check !== undefined && frontmatter.check !== null && !isString(frontmatter.check)) {
    console.warn(`[loops] skipped ${filePath}: frontmatter "check" must be a shell command string`);
    return null;
  }
  const check = asNonEmptyString(frontmatter.check)?.trim();
  if (check && check.length > MAX_TASK_CHECK_LENGTH) {
    console.warn(`[loops] skipped ${filePath}: frontmatter "check" exceeds ${MAX_TASK_CHECK_LENGTH} characters`);
    return null;
  }

  const timezone = asNonEmptyString(frontmatter.timezone);
  const agent = asNonEmptyString(frontmatter.agent);
  const schedule: LoopDefinition['schedule'] = { kind: 'cron', cron };
  if (timezone) schedule.timezone = timezone;
  const execution: LoopDefinition['execution'] = {
    prompt,
    providerID: providerModel.providerId,
    modelID: providerModel.modelId,
  };
  if (agent) execution.agent = agent;
  if (check) execution.check = check;

  return {
    name,
    enabled: isBoolean(frontmatter.enabled) ? frontmatter.enabled : false,
    schedule,
    execution,
  };
};

export const loopFingerprint = (definition: LoopDefinition) => createHash('sha256')
  .update(JSON.stringify({ name: definition.name, schedule: definition.schedule, execution: definition.execution }))
  .digest('hex');

export const isLoopCheckApproved = (loopFile: string, check: string, approvals: JsonObject) => {
  if (path.dirname(path.resolve(loopFile)) === USER_LOOP_ROOT()) return !personalLoopNeedsApproval(loopFile);
  if (isInUserLoopRoot(loopFile) && personalLoopNeedsApproval(loopFile)) return false;
  const definition = parseLoopDefinition(loopFile);
  return definition !== null && definition.execution.check === check && approvals[loopFile] === loopFingerprint(definition);
};

export const setLoopFileEnabled = (filePath: string, enabled: boolean) => {
  if (!parseLoopDefinition(filePath)) {
    return false;
  }
  const { frontmatter, body } = parseMdFile(filePath);
  writeMdFile(filePath, { ...(frontmatter ?? {}), enabled: Boolean(enabled) }, body);
  if (enabled && isInUserLoopRoot(filePath)) approvePersonalLoop(filePath);
  return true;
};

const walkLoopMdFiles = (rootDir: string) => {
  if (!rootDir) {
    return [];
  }
  try {
    return fs.readdirSync(rootDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => path.join(rootDir, entry.name))
      .sort();
  } catch (error) {
    const code = controlErrorFields(error)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw error;
  }
};

export const discoverLoopFiles = (projectPath: string | null | undefined) => {
  const files: LoopFile[] = [];
  const projectRoots = new Set<string>();
  if (projectPath) {
    const worktreeRoot = findWorktreeRoot(projectPath) || path.resolve(projectPath);
    for (const ancestor of getAncestors(projectPath, worktreeRoot)) {
      const root = path.join(ancestor, '.agents', LOOP_DIR_NAME);
      const physicalRoot = realPathOrResolved(root);
      if (projectRoots.has(physicalRoot)) continue;
      projectRoots.add(physicalRoot);
      for (const filePath of walkLoopMdFiles(root)) {
        files.push({ filePath, scope: 'project' });
      }
    }
  }
  if (projectRoots.has(realPathOrResolved(USER_LOOP_ROOT()))) return files;
  return [...walkLoopMdFiles(USER_LOOP_ROOT()).map((filePath): LoopFile => ({ filePath, scope: 'user' })), ...files];
};

export const discoverLoops = (projectPath: string | null | undefined) => {
  const byName = new Map<string, DiscoveredLoop>();
  const loops: DiscoveredLoop[] = [];
  for (const { filePath, scope } of discoverLoopFiles(projectPath)) {
    const accountImported = isInUserLoopRoot(filePath) && personalLoopWasImported(filePath);
    const definition = parseLoopDefinition(filePath);
    if (!definition) {
      const held = accountImported && personalLoopNeedsApproval(filePath);
      loops.push({ scope, filePath, definition: null, held });
      continue;
    }
    if (accountImported && personalLoopNeedsApproval(filePath)) definition.enabled = false;
    const loop: DiscoveredLoop = { scope, filePath, definition, fingerprint: loopFingerprint(definition) };
    if (accountImported) {
      loop.accountImportId = `loop:account:${createHash('sha256').update(path.basename(filePath)).digest('hex')}`;
      loops.push(loop);
      continue;
    }
    const existing = byName.get(definition.name);
    if (existing && (existing.scope === 'project' || scope === 'user')) {
      continue;
    }
    byName.set(definition.name, loop);
  }
  for (const entry of byName.values()) {
    loops.push(entry);
  }
  return loops;
};

export const readProjectLoops = async (projectPath: string, logger: { warn?: (message: string, details: { projectPath: string; error: string }) => void }) => {
  if (await directoryReachability.isUnreachable(projectPath)) return null;
  const roots = [USER_LOOP_ROOT(), ...getAncestors(projectPath, findWorktreeRoot(projectPath) || projectPath).map((folder) => path.join(folder, '.agents', LOOP_DIR_NAME))];
  if ((await Promise.all(roots.map(directoryReachability.isUnreachable))).includes(true)) return null;
  try {
    return discoverLoops(projectPath);
  } catch (error) {
    logger.warn?.('[ScheduledTasks] kept the saved loop tasks: their folder could not be read', {
      projectPath,
      error: String(controlErrorFields(error)?.message ?? error),
    });
    return null;
  }
};
