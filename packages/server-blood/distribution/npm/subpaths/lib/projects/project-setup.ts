import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isBoolean, isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../magic-prompts/runtime.js';
import type { SharedProjectConfig, SharedProjectDocument, StoredProjectSetupPatch } from './contracts.js';
import type * as API from '../../../contracts/lib/projects/project-setup.js';
export { actionPlatformOf, isActionForPlatform } from '../../action-platform.js';

export const SHARED_CONFIG_RELATIVE_PATH = '.openchamber/project.json';
export const DEFAULT_PLANS_DIR = '.openchamber/plans';
export const NOTES_TODOS_RELATIVE_PATH = '.openchamber/notes-todos.json';
export const SHARED_SETUP_KEYS = Object.freeze([
  'version', 'setupWorktree', 'setupWorktreeWait', 'teardownWorktree', 'projectActions', 'draftStarters', 'plansDir',
]);
export const EMPTY_SHARED_PROJECT_CONFIG: typeof API.EMPTY_SHARED_PROJECT_CONFIG = Object.freeze({
  setupWorktree: [], setupWorktreeWait: null, teardownWorktree: [], projectActions: [], draftStarters: [], plansDir: null,
});
export const sanitizeSetupCommands = binding<typeof API.sanitizeSetupCommands>('spaces.setupCommands');
export const sanitizeProjectActions = binding<typeof API.sanitizeProjectActions>('spaces.setupActions');
export const sanitizeDraftStarters = binding<typeof API.sanitizeDraftStarters>('spaces.setupStarters');
const ids = binding<typeof API.sanitizeSetupCommands>('spaces.setupIDs');
const plans = binding<(input: Parameters<typeof API.normalizePlansDir>[0], drive: RegExp) => string | null>('spaces.setupPlans');
export const normalizePlansDir: typeof API.normalizePlansDir = z.unknown().transform(value => plans(value, /^[A-Za-z]:/)).parse;
const trim = <T>(value: T) => isString(value) ? value.trim() : '';
const mode = z.enum(['append', 'replace']);
const trust = z.object({ hash: z.string().trim().min(1), trustedAt: z.number().catch(0) });
const plansError = 'plansDir must be a relative path inside the repository';
export const projectSetupViewOf: typeof API.projectSetupViewOf = z.unknown().transform((raw): ReturnType<typeof API.projectSetupViewOf> => {
  const data = isRecord(raw) ? raw : {};
  const projectActions = sanitizeProjectActions(data.projectActions);
  const primary = trim(data.projectActionsPrimaryId);
  const wait = data['setup-worktree-wait'];
  return {
    setupWorktree: sanitizeSetupCommands(data['setup-worktree']),
    setupWorktreeWait: isBoolean(wait) ? wait : null,
    setupWorktreeMode: mode.safeParse(data.setupWorktreeMode).data ?? 'append',
    teardownWorktree: sanitizeSetupCommands(data.teardownWorktree),
    createWorktreeCommand: trim(data.createWorktreeCommand).slice(0, 4000),
    projectActions, projectActionsPrimaryId: projectActions.some(item => item.id === primary) ? primary : null,
    draftStarters: sanitizeDraftStarters(data.draftStarters), hiddenSharedActionIds: ids(data.hiddenSharedActionIds),
    sharedTrust: trust.safeParse(data.sharedTrust).data ?? null, notesTodosInRepository: data.notesTodosInRepository === true,
  };
}).parse;
function commands(patch: SharedProjectDocument, key: 'setupWorktree' | 'teardownWorktree') {
  if (!Array.isArray(patch[key])) throw new Error(`${key} must be an array of commands`);
  return sanitizeSetupCommands(patch[key]);
}
function array(patch: SharedProjectDocument, key: string) {
  const value = patch[key];
  if (!Array.isArray(value)) throw new Error(`${key} must be an array`);
  return value;
}
export const projectSetupPatchToStored: typeof API.projectSetupPatchToStored = z.unknown().transform(data => {
  if (!isRecord(data)) throw new Error('patch must be an object');
  const out: StoredProjectSetupPatch = {};
  if ('setupWorktree' in data) out['setup-worktree'] = commands(data, 'setupWorktree');
  if ('setupWorktreeWait' in data) {
    if (!isBoolean(data.setupWorktreeWait)) throw new Error('setupWorktreeWait must be a boolean');
    out['setup-worktree-wait'] = data.setupWorktreeWait;
  }
  if ('teardownWorktree' in data) out.teardownWorktree = commands(data, 'teardownWorktree');
  if ('createWorktreeCommand' in data) {
    if (!isString(data.createWorktreeCommand)) throw new Error('createWorktreeCommand must be a string');
    out.createWorktreeCommand = data.createWorktreeCommand.trim().slice(0, 4000) || undefined;
  }
  if ('projectActions' in data) out.projectActions = sanitizeProjectActions(array(data, 'projectActions'));
  if ('projectActionsPrimaryId' in data) {
    const primary = data.projectActionsPrimaryId;
    if (primary !== null && !isString(primary)) throw new Error('projectActionsPrimaryId must be a string or null');
    out.projectActionsPrimaryId = trim(primary) || undefined;
  }
  if ('draftStarters' in data) out.draftStarters = sanitizeDraftStarters(array(data, 'draftStarters'));
  if ('hiddenSharedActionIds' in data) out.hiddenSharedActionIds = ids(array(data, 'hiddenSharedActionIds'));
  if ('setupWorktreeMode' in data) {
    const parsed = mode.safeParse(data.setupWorktreeMode).data;
    if (!parsed) throw new Error('setupWorktreeMode must be "append" or "replace"');
    out.setupWorktreeMode = parsed;
  }
  if ('sharedTrustHash' in data) {
    const hash = trim(data.sharedTrustHash);
    if (data.sharedTrustHash !== null && !hash) throw new Error('sharedTrustHash must be a non-empty string or null');
    out.sharedTrust = hash ? { hash, trustedAt: Date.now() } : undefined;
  }
  if ('notesTodosInRepository' in data) {
    if (!isBoolean(data.notesTodosInRepository)) throw new Error('notesTodosInRepository must be a boolean');
    out.notesTodosInRepository = data.notesTodosInRepository || undefined;
  }
  if ('projectPath' in data) {
    if (!isString(data.projectPath)) throw new Error('projectPath must be a string');
    if (data.projectPath.trim()) out.projectPath = data.projectPath.trim();
  }
  return out;
}).parse;
export const applySharedProjectSetupPatch: typeof API.applySharedProjectSetupPatch = (current, patch) => {
  if (!isRecord(patch)) throw new Error('patch must be an object');
  const out = { ...current };
  if ('setupWorktree' in patch) out.setupWorktree = commands(patch, 'setupWorktree');
  if ('setupWorktreeWait' in patch) {
    const value = patch.setupWorktreeWait;
    if (value !== null && !isBoolean(value)) throw new Error('setupWorktreeWait must be a boolean or null');
    out.setupWorktreeWait = value;
  }
  if ('teardownWorktree' in patch) out.teardownWorktree = commands(patch, 'teardownWorktree');
  if ('projectActions' in patch) out.projectActions = sanitizeProjectActions(array(patch, 'projectActions'));
  if ('draftStarters' in patch) out.draftStarters = sanitizeDraftStarters(array(patch, 'draftStarters'));
  if ('plansDir' in patch) {
    const value = patch.plansDir;
    out.plansDir = normalizePlansDir(value);
    if (!out.plansDir && value !== null && !(isString(value) && !value.trim())) throw new Error(plansError);
  }
  return out;
};
export const parseSharedProjectConfig: typeof API.parseSharedProjectConfig = raw => {
  let document: JsonValue;
  try { document = JSON.parse(raw); }
  catch (error) { return { status: 'invalid', reason: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` }; }
  if (!isRecord(document)) return { status: 'invalid', reason: 'not an object' };
  if (document.version !== 1) return { status: 'invalid', reason: `unsupported version ${JSON.stringify(document.version)}` };
  for (const key of SHARED_SETUP_KEYS.slice(1, -1)) {
    if (!(key in document)) continue;
    const bool = key === 'setupWorktreeWait';
    if (bool ? !isBoolean(document[key]) : !Array.isArray(document[key])) {
      return { status: 'invalid', reason: `${key} must be ${bool ? 'a boolean' : 'an array'}`, document };
    }
  }
  const plansDir = normalizePlansDir(document.plansDir);
  if ('plansDir' in document && document.plansDir !== null && !plansDir) return { status: 'invalid', reason: plansError, document };
  return { status: 'ok', document, config: {
    setupWorktree: sanitizeSetupCommands(document.setupWorktree),
    setupWorktreeWait: isBoolean(document.setupWorktreeWait) ? document.setupWorktreeWait : null,
    teardownWorktree: sanitizeSetupCommands(document.teardownWorktree), projectActions: sanitizeProjectActions(document.projectActions),
    draftStarters: sanitizeDraftStarters(document.draftStarters), plansDir,
  } };
};
export const sharedPlansDirOf: typeof API.sharedPlansDirOf = read => {
  if (read.status === 'ok') return read.config.plansDir ?? DEFAULT_PLANS_DIR;
  if (read.status === 'missing') return DEFAULT_PLANS_DIR;
  if (read.document) {
    if (!('plansDir' in read.document) || read.document.plansDir === null) return DEFAULT_PLANS_DIR;
    const dir = normalizePlansDir(read.document.plansDir);
    if (dir) return dir;
  }
  throw Object.assign(new Error(`${SHARED_CONFIG_RELATIVE_PATH} is invalid: ${read.reason}`), { code: 'shared_config_invalid' });
};
export const sharedTrustHashOf: typeof API.sharedTrustHashOf = ({ setupWorktree, teardownWorktree, projectActions }) => {
  const actions = projectActions.map(({ id, command, runIn }) => ({ id, command, ...(runIn && { runIn }) }))
    .sort((a, b) => a.id === b.id ? 0 : a.id < b.id ? -1 : 1);
  if (!actions.length && !setupWorktree.length && !teardownWorktree.length) return null;
  const executable = { setupWorktree, projectActions: actions, ...(teardownWorktree.length && { teardownWorktree }) };
  return `sha256:${createHash('sha256').update(JSON.stringify(executable)).digest('hex')}`;
};
const tag = <T>(entries: T[], source: 'shared' | 'personal') => entries.map(item => ({ ...item, source }));
const starterKey = (item: SharedProjectConfig['draftStarters'][number]) => `${item.type}:${item.name}`;
export const mergeProjectSetup: typeof API.mergeProjectSetup = (personal, read) => {
  const shared = read.status === 'ok' ? read.config : EMPTY_SHARED_PROJECT_CONFIG;
  const hidden = new Set([...personal.hiddenSharedActionIds, ...personal.projectActions.map(item => item.id)]);
  const existing = new Set(shared.draftStarters.map(starterKey));
  const hash = sharedTrustHashOf(shared);
  return {
    trust: { hash, trusted: hash === null || hash === personal.sharedTrust?.hash },
    setupWorktree: personal.setupWorktreeMode === 'replace' ? personal.setupWorktree : shared.setupWorktree.concat(personal.setupWorktree),
    setupWorktreeWait: personal.setupWorktreeWait !== null ? personal.setupWorktreeWait : shared.setupWorktreeWait === true,
    teardownWorktree: shared.teardownWorktree.concat(personal.teardownWorktree),
    projectActions: [...tag(shared.projectActions.filter(item => !hidden.has(item.id)), 'shared'), ...tag(personal.projectActions, 'personal')],
    projectActionsPrimaryId: personal.projectActionsPrimaryId,
    draftStarters: [...tag(shared.draftStarters, 'shared'), ...tag(personal.draftStarters.filter(item => !existing.has(starterKey(item))), 'personal')],
    shared: { status: read.status, path: SHARED_CONFIG_RELATIVE_PATH, ...shared, ...(read.status === 'invalid' && { reason: read.reason }) },
    personal,
  };
};
const extras = (doc: SharedProjectDocument) => isRecord(doc) ? Object.entries(doc).filter(([key]) => !SHARED_SETUP_KEYS.includes(key)) : [];
export const defineOwnEntry: typeof API.defineOwnEntry = (target, key, value) => {
  Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: true });
};
export const isSharedProjectConfigEmpty: typeof API.isSharedProjectConfigEmpty = (config, doc = {}) =>
  !config.setupWorktree.length && !config.teardownWorktree.length && !config.projectActions.length &&
  !config.draftStarters.length && config.setupWorktreeWait === null && config.plansDir === null && !extras(doc).length;
export const serializeSharedProjectConfig: typeof API.serializeSharedProjectConfig = (config, doc = {}) => {
  const output: SharedProjectDocument = { version: 1 };
  if (config.setupWorktree.length) output.setupWorktree = config.setupWorktree;
  if (config.setupWorktreeWait !== null) output.setupWorktreeWait = config.setupWorktreeWait;
  if (config.teardownWorktree.length) output.teardownWorktree = config.teardownWorktree;
  if (config.projectActions.length) output.projectActions = sanitizeProjectActions(config.projectActions).map(item => {
    const { icon, ...rest } = item;
    return icon === null ? rest : item;
  });
  if (config.draftStarters.length) output.draftStarters = config.draftStarters;
  if (config.plansDir !== null) output.plansDir = config.plansDir;
  for (const [key, value] of extras(doc)) defineOwnEntry(output, key, value);
  return JSON.stringify(output, null, 2) + '\n';
};
export const isProjectSetupValidationError: typeof API.isProjectSetupValidationError = error =>
  error instanceof Error && /must be|is required|unsupported characters|not found/.test(error.message);
