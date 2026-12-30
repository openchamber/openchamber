import { createHash, randomUUID } from 'node:crypto';
import type { promises as fsPromises } from 'node:fs';
import type { PlatformPath } from 'node:path';
import { createProjectLocationResolver } from '../magic-prompts/runtime.js';
import type { JsonObject, JsonValue, ResolveProjectRoots } from '../magic-prompts/runtime.js';
import {
  HOOK_EVENT_CATALOG,
  HookValidationError,
  hookFingerprint,
  normalizeHookInputs,
  parseStoredHooks,
} from './events.js';
import type { HookDefinition, HookEventInfo } from './events.js';

type SharedProjectFileOwner = {
  readSharedProjectFile: (
    projectPath: string,
  ) => Promise<
    | { status: 'missing' }
    | { status: 'ok'; document: { [key: string]: JsonValue } }
    | { status: 'invalid'; reason: string }
  >;
  updateSharedProjectEntry: (
    projectId: string,
    projectPath: string,
    key: string,
    mutate: (stored: JsonValue | undefined) => JsonValue | undefined,
  ) => Promise<JsonValue | undefined>;
};

export type HookProject = { id: string; path: string };
export type HookScope = 'global' | 'project';
export type HookApprovalState = { status: 'ok' } | { status: 'invalid'; reason: string };
export type HookView = HookDefinition & { scope: HookScope; approved: boolean };
export type HookScopeState =
  | { status: 'ok'; revision: string; hooks: HookView[] }
  | { status: 'invalid'; reason: string };
export interface HooksView {
  version: 1;
  events: readonly HookEventInfo[];
  approvals: HookApprovalState;
  global: HookScopeState;
  project?: { id: string; path: string; file: string; scope: HookScopeState };
}
export type EffectiveHook = { scope: HookScope; hook: HookDefinition };

export class HookStorageError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'HookStorageError';
    this.code = code;
  }
}

export interface HookRuntimeDependencies {
  fsPromises: Pick<typeof fsPromises, 'mkdir' | 'readFile' | 'rename' | 'rm' | 'writeFile' | 'realpath'>;
  path: PlatformPath;
  dataDir: string;
  projectConfigRuntime: SharedProjectFileOwner;
  listProjects: () => HookProject[] | Promise<HookProject[]>;
  resolveRoots: ResolveProjectRoots;
  now?: () => string;
  idFactory?: () => string;
}

type ApprovalRecord = { fingerprint: string; approvedAt: string };
type Approvals = {
  global: Map<string, ApprovalRecord>;
  projects: Map<string, Map<string, ApprovalRecord>>;
};

type ProjectHooksState =
  | { status: 'ok' | 'missing'; hooks: HookDefinition[] }
  | { status: 'invalid'; code: 'project_hooks_invalid' | 'project_config_invalid'; reason: string };

type GlobalHooksState =
  | { status: 'ok'; hooks: HookDefinition[] }
  | { status: 'invalid'; reason: string };

const GLOBAL_FILE_NAME = 'hooks.json';
const APPROVALS_FILE_NAME = 'hook-approvals.json';
const PROJECT_KEY = 'hooks';
const PROJECT_FILE = '.openchamber/project.json';

const isString = (value: JsonValue | undefined): value is string => typeof value === 'string';

const isPlainObject = (value: JsonValue | undefined): value is JsonObject => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const hasOwn = (input: JsonObject, key: string) => Object.prototype.hasOwnProperty.call(input, key);

const defineEntry = (target: JsonObject, key: string, value: JsonValue) => {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
};

const isMissingFileError = (value: unknown): value is { code: 'ENOENT' } => (
  value !== null && typeof value === 'object' && 'code' in value && value.code === 'ENOENT'
);

const isSharedConfigError = (value: unknown): value is { code: 'shared_config_invalid'; message: string } => (
  value !== null && typeof value === 'object' && 'code' in value && value.code === 'shared_config_invalid'
  && 'message' in value && typeof value.message === 'string'
);

const hookToJson = (hook: HookDefinition) => ({
  id: hook.id,
  name: hook.name,
  event: hook.event,
  matcher: hook.matcher,
  command: hook.command,
  timeoutMs: hook.timeoutMs,
  enabled: hook.enabled,
});

const scopeRevision = (projectKey: string | null, hooks: readonly HookDefinition[], approvals?: Map<string, ApprovalRecord>) => {
  const entries = hooks.map(hook => [hookFingerprint(hook), approvals?.get(hook.id)?.fingerprint]);
  return createHash('sha256').update(JSON.stringify([projectKey, entries])).digest('hex');
};

const approvalToJson = (record: ApprovalRecord) => ({
  fingerprint: record.fingerprint,
  approvedAt: record.approvedAt,
});

export const createHooksRuntime = ({
  fsPromises,
  path,
  dataDir,
  projectConfigRuntime,
  listProjects,
  resolveRoots,
  now = () => new Date().toISOString(),
  idFactory = () => `hook_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
}: HookRuntimeDependencies) => {
  const globalFilePath = path.join(dataDir, GLOBAL_FILE_NAME);
  const approvalsFilePath = path.join(dataDir, APPROVALS_FILE_NAME);

  const locate = createProjectLocationResolver({
    path,
    realpath: (value) => fsPromises.realpath(value),
    listProjects,
    resolveRoots,
  });

  let mutationQueue: Promise<unknown> = Promise.resolve();
  const enqueueMutation = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationQueue.then(operation, operation);
    mutationQueue = result.catch(() => {});
    return result;
  };

  const readJsonObjectFile = async (filePath: string, subject: string, unreadableCode: string, invalidCode: string): Promise<JsonObject | null> => {
    let raw: string;
    try {
      raw = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw new HookStorageError(`Failed to read ${subject}: ${error instanceof Error ? error.message : String(error)}`, unreadableCode);
    }
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new HookStorageError(`${subject} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, invalidCode);
    }
    if (!isPlainObject(parsed)) throw new HookStorageError(`${subject} must be an object`, invalidCode);
    return parsed;
  };

  const writeJsonAtomic = async (filePath: string, document: JsonObject) => {
    await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      await fsPromises.writeFile(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
      await fsPromises.rename(temporaryPath, filePath);
    } catch (error) {
      await fsPromises.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  };

  const parseGlobalHooks = (document: JsonObject | null) => {
    if (document === null || !hasOwn(document, PROJECT_KEY) || document.hooks === undefined) return [];
    try {
      return parseStoredHooks(document.hooks);
    } catch (error) {
      if (error instanceof HookValidationError) {
        throw new HookStorageError(`${GLOBAL_FILE_NAME} is invalid: ${error.message}`, 'global_hooks_invalid');
      }
      throw error;
    }
  };

  const readGlobalState = async (): Promise<GlobalHooksState> => {
    try {
      const document = await readJsonObjectFile(globalFilePath, GLOBAL_FILE_NAME, 'global_hooks_unreadable', 'global_hooks_invalid');
      return { status: 'ok', hooks: parseGlobalHooks(document) };
    } catch (error) {
      if (error instanceof HookStorageError) return { status: 'invalid', reason: error.message };
      throw error;
    }
  };

  const readProjectHooksState = async (project: HookProject): Promise<ProjectHooksState> => {
    const read = await projectConfigRuntime.readSharedProjectFile(project.path);
    if (read.status === 'missing') return { status: 'missing', hooks: [] };
    if (read.status === 'invalid') {
      return { status: 'invalid', code: 'project_config_invalid', reason: `Cannot read ${PROJECT_FILE}: ${read.reason}` };
    }
    if (!hasOwn(read.document, PROJECT_KEY) || read.document[PROJECT_KEY] === undefined) {
      return { status: 'missing', hooks: [] };
    }
    try {
      return { status: 'ok', hooks: parseStoredHooks(read.document[PROJECT_KEY]) };
    } catch (error) {
      if (error instanceof HookValidationError) {
        return { status: 'invalid', code: 'project_hooks_invalid', reason: `Hooks in ${PROJECT_FILE} are invalid: ${error.message}` };
      }
      throw error;
    }
  };

  const writeProjectHooks = async (project: HookProject, hooks: HookDefinition[], checkRevision: (current: HookDefinition[]) => void) => {
    try {
      await projectConfigRuntime.updateSharedProjectEntry(project.id, project.path, PROJECT_KEY, (stored) => {
        try {
          checkRevision(stored === undefined ? [] : parseStoredHooks(stored));
        } catch (error) {
          if (error instanceof HookValidationError) {
            throw new HookStorageError(`Hooks in ${PROJECT_FILE} are invalid: ${error.message}`, 'project_hooks_invalid');
          }
          throw error;
        }
        return hooks.length > 0 ? hooks.map(hookToJson) : undefined;
      });
    } catch (error) {
      if (error instanceof HookStorageError) throw error;
      if (isSharedConfigError(error)) throw new HookStorageError(error.message, 'project_config_invalid');
      if (error instanceof Error && error.message === 'project checkout not found') {
        throw new HookStorageError('Project checkout not found', 'project_checkout_missing');
      }
      if (error instanceof Error && error.message === 'projectId contains unsupported characters') {
        throw new HookStorageError('This project id cannot hold hooks', 'project_id_unsupported');
      }
      throw error;
    }
  };

  const parseApprovalRecord = (value: JsonValue | undefined): ApprovalRecord | null => {
    if (!isPlainObject(value)) return null;
    if (!isString(value.fingerprint) || !/^[a-f0-9]{64}$/.test(value.fingerprint)) return null;
    if (!isString(value.approvedAt) || !value.approvedAt) return null;
    return { fingerprint: value.fingerprint, approvedAt: value.approvedAt };
  };

  const parseApprovals = (document: JsonObject | null): Approvals => {
    const approvals: Approvals = { global: new Map(), projects: new Map() };
    if (document === null) return approvals;
    if (document.global !== undefined) {
      if (!isPlainObject(document.global)) {
        throw new HookStorageError(`${APPROVALS_FILE_NAME} has an invalid global map`, 'approvals_invalid');
      }
      for (const [id, rawRecord] of Object.entries(document.global)) {
        const record = parseApprovalRecord(rawRecord);
        if (!record) throw new HookStorageError(`${APPROVALS_FILE_NAME} has an invalid record for ${JSON.stringify(id)}`, 'approvals_invalid');
        approvals.global.set(id, record);
      }
    }
    if (document.projects !== undefined) {
      if (!isPlainObject(document.projects)) {
        throw new HookStorageError(`${APPROVALS_FILE_NAME} has an invalid projects map`, 'approvals_invalid');
      }
      for (const [projectKey, rawMap] of Object.entries(document.projects)) {
        if (!isPlainObject(rawMap)) {
          throw new HookStorageError(`${APPROVALS_FILE_NAME} has an invalid project map for ${JSON.stringify(projectKey)}`, 'approvals_invalid');
        }
        const map = new Map<string, ApprovalRecord>();
        for (const [id, rawRecord] of Object.entries(rawMap)) {
          const record = parseApprovalRecord(rawRecord);
          if (!record) throw new HookStorageError(`${APPROVALS_FILE_NAME} has an invalid record for ${JSON.stringify(id)}`, 'approvals_invalid');
          map.set(id, record);
        }
        if (map.size > 0) approvals.projects.set(projectKey, map);
      }
    }
    return approvals;
  };

  const readApprovalsWithDocument = async () => {
    const document = await readJsonObjectFile(approvalsFilePath, APPROVALS_FILE_NAME, 'approvals_unreadable', 'approvals_invalid');
    return { document, approvals: parseApprovals(document) };
  };

  const serializeApprovals = (document: JsonObject | null, approvals: Approvals) => {
    const next: JsonObject = {};
    if (document) {
      for (const [key, value] of Object.entries(document)) {
        if (key !== 'version' && key !== 'global' && key !== 'projects') defineEntry(next, key, value);
      }
    }
    defineEntry(next, 'version', 1);
    const global: JsonObject = {};
    for (const [id, record] of approvals.global) defineEntry(global, id, approvalToJson(record));
    defineEntry(next, 'global', global);
    const projects: JsonObject = {};
    for (const [projectKey, map] of approvals.projects) {
      if (map.size === 0) continue;
      const entry: JsonObject = {};
      for (const [id, record] of map) defineEntry(entry, id, approvalToJson(record));
      defineEntry(projects, projectKey, entry);
    }
    defineEntry(next, 'projects', projects);
    return next;
  };

  const writeGlobalHooks = async (document: JsonObject | null, hooks: HookDefinition[]) => {
    const next: JsonObject = {};
    if (document) {
      for (const [key, value] of Object.entries(document)) {
        if (key !== 'version' && key !== 'hooks') defineEntry(next, key, value);
      }
    }
    defineEntry(next, 'version', 1);
    defineEntry(next, 'hooks', hooks.map(hookToJson));
    await writeJsonAtomic(globalFilePath, next);
  };

  const canonicalProjectKey = async (projectPath: string) => {
    try {
      return await fsPromises.realpath(projectPath);
    } catch {
      return path.resolve(projectPath);
    }
  };

  const isApproved = (map: Map<string, ApprovalRecord> | undefined, hook: HookDefinition) => {
    const record = map?.get(hook.id);
    return Boolean(record && record.fingerprint === hookFingerprint(hook));
  };

  const findProject = async (projectId: string): Promise<HookProject | null> => {
    const projects = await listProjects();
    return projects.find((project) => project.id === projectId) ?? null;
  };

  const listView = async (project: HookProject | null): Promise<HooksView> => {
    let approvals: Approvals | null = null;
    let approvalsState: HookApprovalState;
    try {
      approvals = (await readApprovalsWithDocument()).approvals;
      approvalsState = { status: 'ok' };
    } catch (error) {
      if (!(error instanceof HookStorageError)) throw error;
      approvalsState = { status: 'invalid', reason: error.message };
    }

    const [globalState, projectState, projectKey] = await Promise.all([
      readGlobalState(),
      project ? readProjectHooksState(project) : Promise.resolve(null),
      project ? canonicalProjectKey(project.path) : Promise.resolve(null),
    ]);

    const globalScope: HookScopeState = globalState.status === 'invalid'
      ? { status: 'invalid', reason: globalState.reason }
      : {
        status: 'ok',
        revision: scopeRevision(null, globalState.hooks, approvals?.global),
        hooks: globalState.hooks.map((hook) => ({ ...hook, scope: 'global' as const, approved: isApproved(approvals?.global, hook) })),
      };

    const view: HooksView = {
      version: 1,
      events: HOOK_EVENT_CATALOG,
      approvals: approvalsState,
      global: globalScope,
    };
    if (!project) return view;

    const projectHookApprovals = projectKey ? approvals?.projects.get(projectKey) : undefined;
    let projectScope: HookScopeState;
    if (projectState?.status === 'invalid') {
      projectScope = { status: 'invalid', reason: projectState.reason };
    } else {
      projectScope = {
        status: 'ok',
        revision: scopeRevision(projectKey, projectState?.hooks ?? [], projectHookApprovals),
        hooks: (projectState?.hooks ?? []).map((hook) => ({
          ...hook,
          scope: 'project' as const,
          approved: isApproved(projectHookApprovals, hook),
        })),
      };
    }
    view.project = { id: project.id, path: project.path, file: PROJECT_FILE, scope: projectScope };
    return view;
  };

  const saveScope = async ({
    scope,
    project,
    revision,
    hooks: rawHooks,
    approveIds: rawApproveIds,
  }: {
    scope: HookScope;
    project: HookProject | null;
    revision: string | undefined;
    hooks: JsonValue | undefined;
    approveIds?: JsonValue | undefined;
  }): Promise<HooksView> => enqueueMutation(async () => {
    const hooks = normalizeHookInputs(rawHooks, idFactory);
    const ids = new Set(hooks.map((hook) => hook.id));
    const approveIds: string[] = [];
    if (rawApproveIds !== undefined) {
      if (!Array.isArray(rawApproveIds)) throw new HookValidationError('approveIds must be a list of hook ids');
      for (const id of rawApproveIds) {
        if (!isString(id)) throw new HookValidationError('approveIds must be a list of hook ids');
        if (!ids.has(id)) throw new HookValidationError(`Cannot approve unknown hook ${JSON.stringify(id)}`);
        approveIds.push(id);
      }
    }
    const approveSet = new Set(approveIds);

    const { document: approvalsDocument, approvals } = await readApprovalsWithDocument();

    if (scope === 'project' && !project) throw new HookStorageError('Project is required for the project scope', 'project_not_found');
    const projectKey = scope === 'project' && project ? await canonicalProjectKey(project.path) : null;
    const records = projectKey === null ? approvals.global : approvals.projects.get(projectKey) ?? new Map<string, ApprovalRecord>();
    const checkRevision = (current: HookDefinition[]) => {
      if (revision !== scopeRevision(projectKey, current, records)) {
        throw new HookStorageError('Hooks changed. Reload and review the current definitions before saving.', 'hooks_conflict');
      }
    };
    if (scope === 'project' && project) {
      await writeProjectHooks(project, hooks, checkRevision);
    } else {
      const existing = await readJsonObjectFile(globalFilePath, GLOBAL_FILE_NAME, 'global_hooks_unreadable', 'global_hooks_invalid');
      checkRevision(parseGlobalHooks(existing));
      await writeGlobalHooks(existing, hooks);
    }

    let changed = false;
    for (const id of records.keys()) {
      if (!ids.has(id)) {
        records.delete(id);
        changed = true;
      }
    }
    for (const hook of hooks) {
      if (!approveSet.has(hook.id)) continue;
      records.set(hook.id, { fingerprint: hookFingerprint(hook), approvedAt: now() });
      changed = true;
    }
    if (changed) {
      if (projectKey !== null) approvals.projects.set(projectKey, records);
      await writeJsonAtomic(approvalsFilePath, serializeApprovals(approvalsDocument, approvals));
    }
    return listView(project);
  });

  const isInside = (root: string, candidate: string) => {
    const relative = path.relative(path.resolve(root), path.resolve(candidate));
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  };

  const resolveWorkingDirectory = ({ owner, checkoutRoot, primaryRoot }: Awaited<ReturnType<typeof locate>>) => {
    if (!owner) return null;
    const ownerRoot = path.resolve(owner.path);
    const ownerInsideCheckout = ownerRoot !== checkoutRoot && isInside(checkoutRoot, ownerRoot);
    return ownerInsideCheckout || isInside(checkoutRoot, primaryRoot) ? ownerRoot : checkoutRoot;
  };

  const resolveEffectiveHooks = async (directory: string | null): Promise<{ hooks: EffectiveHook[]; workingDirectory: string | null }> => {
    let approvals: Approvals;
    try {
      approvals = (await readApprovalsWithDocument()).approvals;
    } catch {
      return { hooks: [], workingDirectory: null };
    }

    const effective: EffectiveHook[] = [];
    const globalState = approvals.global.size ? await readGlobalState() : null;
    if (globalState?.status === 'ok') {
      for (const hook of globalState.hooks) {
        if (!hook.enabled) continue;
        if (isApproved(approvals.global, hook)) effective.push({ scope: 'global', hook });
      }
    }

    const needsLocation = effective.length > 0 || approvals.projects.size > 0;
    const location = directory && needsLocation ? await locate(directory) : null;
    const owner = location?.owner;
    if (owner) {
      const projectState = await readProjectHooksState(owner);
      if (projectState.status !== 'invalid') {
        const projectApprovals = approvals.projects.get(await canonicalProjectKey(owner.path));
        for (const hook of projectState.hooks) {
          if (hook.enabled && isApproved(projectApprovals, hook)) effective.push({ scope: 'project', hook });
        }
      }
    }
    const workingDirectory = location && owner ? resolveWorkingDirectory(location)
      : directory && path.isAbsolute(directory) ? path.resolve(directory) : null;
    return { hooks: effective, workingDirectory };
  };

  return {
    globalFilePath,
    approvalsFilePath,
    findProject,
    listView,
    saveScope,
    resolveEffectiveHooks,
  };
};

export type HooksRuntime = ReturnType<typeof createHooksRuntime>;
