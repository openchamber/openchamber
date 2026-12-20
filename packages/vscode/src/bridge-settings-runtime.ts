import { OPENCODE_CONFIG_DIR } from './opencodeConfigPaths';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { BUILT_IN_SKILL_LOCATION, type DiscoveredSkill, type SkillScope, type SkillSource } from './opencodeConfig';
import { checkOpenCodeDirectoryTrust, openCodeTrust, type OpenCodeTrustGuard } from './opencodeTrust';
import type { BridgeContext } from './bridge';
import { filterPersistableSettingsChanges, withoutSecretSettings } from './settings-registry-gate';
import { createProjectSetupStore } from './bridge-project-setup-runtime';
import { execGit } from './bridge-git-process-runtime';
import { createMagicPromptService, repositoryOfGitResult, workspaceProjectsOf } from './magic-prompts';
import { createWorktreeRegistry } from '../../web/server/lib/git/worktree-registry.js';
import { withSettingsFileLock } from '../../web/server/lib/settings/settings-lock.js';
import { resetUnmarkedChangesView } from '../../web/server/lib/settings/settings-changes-view.js';
import { publishSettingsFile } from '../../web/server/lib/settings/settings-publication.js';
import { resolveWorkspaceFolders } from './workspaceResolver';
import { dropUnorderedSessionCostChanges } from './settings-session-cost';
import {
  buildPreferencesFields,
  withoutRetiredSettings,
  flattenPreferences,
  instancePartOf,
  legacySettingsDocumentOf,
  profilePartOf,
  parsePreferencesDocument,
  preferencesFilePathFor,
  readSettingsFileTextSync,
  seedPreferencesFrom,
  serializePreferencesDocument,
  type PreferenceFields,
  VSCODE_SETTINGS_SURFACE,
} from './settings-files';
import { parseJsonFileText } from '../../web/server/lib/shared/json-values.js';

const SETTINGS_KEY = 'openchamber.settings';
const OPENCHAMBER_SHARED_SETTINGS_PATH = path.join(os.homedir(), '.config', 'openchamber', 'settings.json');
const OPENCHAMBER_PREFERENCES_PATH = preferencesFilePathFor(OPENCHAMBER_SHARED_SETTINGS_PATH);
const OPENCHAMBER_MAGIC_PROMPTS_PATH = path.join(os.homedir(), '.config', 'openchamber', 'magic-prompts.json');

const worktreeRegistry = createWorktreeRegistry(async (directory, args, failure) => {
  const result = await execGit(args, directory, { env: { LC_ALL: 'C', LANGUAGE: '' } });
  if (result.exitCode !== 0) throw Object.assign(new Error(failure), { stderr: result.stderr });
  return result;
});

export const projectSetupStore = createProjectSetupStore();

export const magicPrompts = createMagicPromptService({
  globalFilePath: OPENCHAMBER_MAGIC_PROMPTS_PATH,
  sharedFiles: projectSetupStore,
  listProjects: () => workspaceProjectsOf(resolveWorkspaceFolders(vscode.workspace.workspaceFolders ?? [])),
  repositoryOf: async (directory) => {
    const porcelain = await worktreeRegistry.readPorcelain(directory).catch((error: Error & { stderr?: string }) => {
      if (error.stderr === undefined) throw error;
      return { stdout: '', stderr: error.stderr, exitCode: 1 };
    });
    return repositoryOfGitResult(typeof porcelain === 'string' ? { stdout: porcelain, stderr: '', exitCode: 0 } : porcelain);
  },
});

const isPathInside = (candidatePath: string, parentPath: string): boolean => {
  const relative = path.relative(parentPath, candidatePath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

const findWorktreeRootForSkills = (workingDirectory?: string): string | null => {
  if (!workingDirectory) return null;
  let current = path.resolve(workingDirectory);
  while (true) {
    const gitPath = path.join(current, '.git');
    try {
      const stat = fs.statSync(gitPath);
      if (stat.isFile()) {
        return current;
      }
    } catch {
      // Continue climbing.
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
};

const getProjectAncestors = (workingDirectory?: string): string[] => {
  if (!workingDirectory) return [];
  const result: string[] = [];
  let current = path.resolve(workingDirectory);
  const stop = findWorktreeRootForSkills(workingDirectory) || current;
  while (true) {
    result.push(current);
    if (current === stop) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return result;
};

const inferSkillScopeAndSourceFromLocation = (location: string, workingDirectory?: string): { scope: SkillScope; source: SkillSource } => {
  const resolvedPath = path.resolve(location);
  const source: SkillSource = resolvedPath.includes(`${path.sep}.agents${path.sep}skills${path.sep}`)
    ? 'agents'
    : resolvedPath.includes(`${path.sep}.claude${path.sep}skills${path.sep}`)
      ? 'claude'
      : 'opencode';

  const projectAncestors = getProjectAncestors(workingDirectory);
  const isProjectScoped = projectAncestors.some((ancestor) => {
    const candidates = [
      path.join(ancestor, '.opencode'),
      path.join(ancestor, '.claude', 'skills'),
      path.join(ancestor, '.agents', 'skills'),
    ];
    return candidates.some((candidate) => isPathInside(resolvedPath, candidate));
  });

  if (isProjectScoped) {
    return { scope: 'project', source };
  }

  const home = os.homedir();
  const userRoots = [
    OPENCODE_CONFIG_DIR,
    path.join(home, '.opencode'),
    path.join(home, '.claude', 'skills'),
    path.join(home, '.agents', 'skills'),
    process.env.OPENCODE_CONFIG_DIR ? path.resolve(process.env.OPENCODE_CONFIG_DIR) : null,
  ].filter((value): value is string => Boolean(value));

  if (userRoots.some((root) => isPathInside(resolvedPath, root))) {
    return { scope: 'user', source };
  }

  return { scope: 'user', source };
};

export const loadSkillBody = async (
  ctx: BridgeContext | undefined,
  skill: DiscoveredSkill,
  workingDirectory?: string,
  trust: OpenCodeTrustGuard = openCodeTrust,
): Promise<DiscoveredSkill> => {
  const apiUrl = ctx?.manager?.getApiUrl();
  if (skill.path !== BUILT_IN_SKILL_LOCATION || skill.content || !apiUrl) return skill;
  const route = `/api/experimental/skill/${encodeURIComponent(skill.id ?? skill.name)}/file/SKILL.md`;
  if (await checkOpenCodeDirectoryTrust(workingDirectory, { path: route, trust })) return skill;
  const headers = new Headers(ctx?.manager?.getOpenCodeAuthHeaders(apiUrl));
  if (workingDirectory) headers.set('x-opencode-directory', encodeURIComponent(workingDirectory));
  try {
    const response = await fetch(new URL(route, apiUrl).toString(), { headers, signal: AbortSignal.timeout(8_000) });
    return response.ok ? { ...skill, content: await response.text() } : skill;
  } catch {
    return skill;
  }
};

export const fetchOpenCodeSkillsFromApi = async (
  ctx: BridgeContext | undefined,
  workingDirectory?: string,
  trust: OpenCodeTrustGuard = openCodeTrust,
): Promise<DiscoveredSkill[] | null> => {
  const refusal = await checkOpenCodeDirectoryTrust(workingDirectory, { path: '/api/skill', trust });
  if (refusal) {
    return null;
  }

  const apiUrl = ctx?.manager?.getApiUrl();
  if (!apiUrl) {
    return null;
  }

  try {
    const url = new URL('/api/skill', apiUrl);

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(workingDirectory ? { 'x-opencode-directory': encodeURIComponent(workingDirectory) } : {}),
        ...(ctx?.manager?.getOpenCodeAuthHeaders() || {}),
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return null;
    }

    const payload = await response.json() as { data?: unknown } | null;
    const skills = payload?.data;
    if (!Array.isArray(skills)) {
      return null;
    }

    return skills
      .map((item) => {
        const name = typeof item?.name === 'string' ? item.name.trim() : '';
        const rawLocation = typeof item?.path === 'string' ? item.path : (typeof item?.location === 'string' ? item.location : '');
        const location = rawLocation.startsWith('/builtin/') || rawLocation.startsWith('skill://') ? BUILT_IN_SKILL_LOCATION : rawLocation;
        const description = typeof item?.description === 'string' ? item.description : '';
        const content = typeof item?.content === 'string' ? item.content : '';
        if (!name || !location) {
          return null;
        }
        if (location === BUILT_IN_SKILL_LOCATION) {
          return {
            id: String(item?.id || name),
            name,
            path: location,
            scope: 'user',
            source: 'opencode',
            description,
            content,
          } as DiscoveredSkill;
        }
        const inferred = inferSkillScopeAndSourceFromLocation(location, workingDirectory);
        return {
          name,
          path: location,
          scope: inferred.scope,
          source: inferred.source,
          description,
          content,
        } as DiscoveredSkill;
      })
      .filter((item): item is DiscoveredSkill => item !== null);
  } catch {
    return null;
  }
};

const setAsideSettingsFiles: string[] = [];

export const withSetAsideSettingsFiles = <Response extends { data?: unknown }>(response: Response): Response => {
  if (setAsideSettingsFiles.length === 0 || !response.data || typeof response.data !== 'object') return response;
  return { ...response, data: { ...response.data, settingsFilesSetAside: setAsideSettingsFiles.splice(0) } };
};

type SettingsTextReader = (filePath: string) => string;

const readSettingsJsonFromDisk = (readText: SettingsTextReader): Record<string, unknown> | null => {
  let parsed: unknown;
  try {
    parsed = parseJsonFileText(readText(OPENCHAMBER_SHARED_SETTINGS_PATH));
  } catch (error) {
    // SAFETY: fs errors carry a `code` string; anything else is a read failure.
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null;
    throw error;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('settings.json does not hold a JSON object');
  }
  // SAFETY: a non-array object parsed from JSON is a string-keyed dictionary.
  return parsed as Record<string, unknown>;
};

let settingsUnreadableLogged = false;

type PreferencesReadResult =
  | { status: 'ok'; fields: PreferenceFields }
  | { status: 'missing' }
  | { status: 'unreadable'; reason: string };

let preferencesUnavailableLogged = false;

const readPreferencesFromDisk = (readText: SettingsTextReader): PreferencesReadResult => {
  let result: PreferencesReadResult;
  try {
    const parsed = parsePreferencesDocument(readText(OPENCHAMBER_PREFERENCES_PATH));
    result = parsed.ok ? { status: 'ok', fields: parsed.fields } : { status: 'unreadable', reason: parsed.reason };
  } catch (error) {
    // SAFETY: fs errors carry a `code` string; anything else is reported by message.
    const code = (error as NodeJS.ErrnoException | null)?.code;
    result = code === 'ENOENT'
      ? { status: 'missing' }
      : { status: 'unreadable', reason: error instanceof Error ? error.message : String(error) };
  }

  if (result.status === 'unreadable') {
    if (!preferencesUnavailableLogged) {
      preferencesUnavailableLogged = true;
      console.warn(`[OpenChamber] ${OPENCHAMBER_PREFERENCES_PATH} could not be read (${result.reason}); profile settings are unavailable until the file is fixed or removed.`);
    }
  }
  return result;
};

let instanceRecoveryPending = false;
let migratedGlobalState = false;

const readSharedSettingsFromDisk = (ctx?: BridgeContext, recover = false) => {
  let blankSettings = false;
  let blankPreferences = false;
  const readText: SettingsTextReader = (filePath) => readSettingsFileTextSync(
    filePath,
    recover ? (name) => {
      if (filePath === OPENCHAMBER_SHARED_SETTINGS_PATH) instanceRecoveryPending = true;
      setAsideSettingsFiles.push(name);
    } : undefined,
    () => {
      if (filePath === OPENCHAMBER_SHARED_SETTINGS_PATH) blankSettings = true;
      else blankPreferences = true;
    },
  );
  const onDisk = readSettingsJsonFromDisk(readText);
  if (onDisk !== null) instanceRecoveryPending = false;
  blankSettings ||= onDisk === null && instanceRecoveryPending;
  if (recover && blankSettings && ctx?.context) migratedGlobalState = true;
  const settings = onDisk ?? (blankSettings ? instancePartOf(globalStateSettingsOf(ctx)) : {});
  const preferences = readPreferencesFromDisk(readText);
  const fields = preferences.status === 'ok' ? preferences.fields : seedPreferencesFrom(stripDerived(settings), Date.now());
  const { settings: document } = resetUnmarkedChangesView(preferences.status === 'unreadable'
    ? settings
    : { ...instancePartOf(settings), ...flattenPreferences(fields, VSCODE_SETTINGS_SURFACE) });
  return { settings, preferences, fields, document, blankSettings, blankPreferences };
};

const writeSharedSettingsToDisk = async (
  document: Record<string, unknown>,
  snapshot: ReturnType<typeof readSharedSettingsFromDisk>,
  changedKeys: Iterable<string> | null = null,
): Promise<void> => {
  if (snapshot.preferences.status === 'unreadable') {
    console.warn('[OpenChamber] preferences.json is unreadable; profile settings were not saved.');
    await publishSettingsFile(OPENCHAMBER_SHARED_SETTINGS_PATH, JSON.stringify({
      ...instancePartOf(document),
      ...profilePartOf(snapshot.settings),
    }, null, 2));
    instanceRecoveryPending = false;
    return;
  }
  const nextFields = buildPreferencesFields(snapshot.fields, document, Date.now(), {
    surface: VSCODE_SETTINGS_SURFACE,
    changedKeys,
  });
  await publishSettingsFile(OPENCHAMBER_PREFERENCES_PATH, serializePreferencesDocument(nextFields));
  await publishSettingsFile(OPENCHAMBER_SHARED_SETTINGS_PATH, JSON.stringify(legacySettingsDocumentOf(document, nextFields), null, 2));
  instanceRecoveryPending = false;
};

const DERIVED_FIELDS = new Set(['themeVariant', 'lastDirectory']);

const stripDerived = (source: Record<string, unknown>): Record<string, unknown> => {
  const next = withoutRetiredSettings(source);
  for (const key of DERIVED_FIELDS) {
    delete next[key];
  }
  return next;
};

let initializingSettings: Promise<void> | null = null;
let pendingMigrationContext: BridgeContext | undefined;

const globalStateSettingsOf = (ctx?: BridgeContext) => resetUnmarkedChangesView(stripDerived(
  ctx?.context?.globalState.get<Record<string, unknown>>(SETTINGS_KEY) || {},
)).settings;

const missingGlobalStateSettings = (snapshot: ReturnType<typeof readSharedSettingsFromDisk>, ctx?: BridgeContext) =>
  migratedGlobalState || snapshot.blankSettings
    ? {}
    : Object.fromEntries(Object.entries(globalStateSettingsOf(ctx)).filter(([key]) => !Object.hasOwn(snapshot.document, key)));

const initializeSettings = (ctx?: BridgeContext) => {
  if (ctx?.context) pendingMigrationContext = ctx;
  if (initializingSettings) return;
  const requestedContext = pendingMigrationContext;
  pendingMigrationContext = undefined;
  initializingSettings = withSettingsFileLock(OPENCHAMBER_SHARED_SETTINGS_PATH, async () => {
    const migrationContext = pendingMigrationContext ?? requestedContext;
    pendingMigrationContext = undefined;
    if (!migrationContext?.context && readSharedSettingsFromDisk().blankSettings) return;
    const snapshot = readSharedSettingsFromDisk(migrationContext, true);
    const missing = missingGlobalStateSettings(snapshot, migrationContext);
    if (Object.keys(missing).length > 0 || snapshot.blankSettings) {
      await writeSharedSettingsToDisk({ ...missing, ...snapshot.document }, snapshot, Object.keys(missing));
    } else if (snapshot.preferences.status === 'missing') {
      await publishSettingsFile(OPENCHAMBER_PREFERENCES_PATH, serializePreferencesDocument(snapshot.fields));
    }
    if (migrationContext?.context && snapshot.preferences.status !== 'unreadable') migratedGlobalState = true;
  }).catch((error) => {
    pendingMigrationContext = undefined;
    console.warn('[OpenChamber] Failed to initialize shared settings:', error instanceof Error ? error.message : String(error));
  }).finally(() => {
    initializingSettings = null;
    if (pendingMigrationContext) {
      initializeSettings(pendingMigrationContext);
      return initializingSettings;
    }
  });
};

const readPersistedSettings = (ctx?: BridgeContext, allowInitialization = true) => {
  try {
    const snapshot = readSharedSettingsFromDisk(ctx);
    if (allowInitialization && (snapshot.blankSettings || snapshot.blankPreferences || snapshot.preferences.status === 'missing'
      || (ctx?.context && !migratedGlobalState && snapshot.preferences.status !== 'unreadable'))) {
      initializeSettings(ctx);
    }
    settingsUnreadableLogged = false;
    return { ...missingGlobalStateSettings(snapshot, ctx), ...stripDerived(snapshot.document) };
  } catch (error) {
    if (!settingsUnreadableLogged) {
      settingsUnreadableLogged = true;
      console.warn(`[OpenChamber] ${OPENCHAMBER_SHARED_SETTINGS_PATH} could not be read (${error instanceof Error ? error.message : String(error)}); settings are not saved until it reads again.`);
    }
    return globalStateSettingsOf(ctx);
  }
};

const readWindowSettings = () => {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
  const themeVariant =
    vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light ||
    vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrastLight
      ? 'light'
      : 'dark';
  return { themeVariant, lastDirectory: workspaceFolder };
};

const settingsForWindow = (settings: Record<string, unknown>): Record<string, unknown> => {
  const persisted = withoutSecretSettings(settings);
  const persistedOpencodeBinary =
    typeof persisted.opencodeBinary === 'string' ? String(persisted.opencodeBinary).trim() : '';
  return {
    ...persisted,
    ...readWindowSettings(),
    opencodeBinary: persistedOpencodeBinary || undefined,
  };
};

export const readSettings = (ctx?: BridgeContext) => settingsForWindow(readPersistedSettings(ctx));

export const readSettingsForBridge = async (ctx?: BridgeContext): Promise<Record<string, unknown>> => {
  const settings = readSettings(ctx);
  if (!initializingSettings) return settings;
  await initializingSettings;
  return settingsForWindow(readPersistedSettings(ctx, false));
};

export const persistSettings = async (changes: Record<string, unknown>, ctx?: BridgeContext): Promise<Record<string, unknown>> => {
  const windowSettings = readWindowSettings();
  const restChanges = filterPersistableSettingsChanges(stripDerived({ ...(changes || {}) }));

  const keysToClear = new Set<string>();

  for (const key of ['defaultModel', 'defaultVariant', 'defaultAgent', 'defaultGitIdentityId', 'opencodeBinary', 'smallModelOverride', 'smallModelVariant', 'walkthroughModelOverride', 'walkthroughModelVariant']) {
    const value = restChanges[key];
    if (typeof value === 'string' && value.trim().length === 0) {
      keysToClear.add(key);
      delete restChanges[key];
    }
  }

  if ('smallModelUseDefault' in restChanges && typeof restChanges.smallModelUseDefault !== 'boolean') {
    delete restChanges.smallModelUseDefault;
  }

  if ('sessionRecapEnabled' in restChanges && typeof restChanges.sessionRecapEnabled !== 'boolean') {
    delete restChanges.sessionRecapEnabled;
  }

  if ('sessionSuggestionEnabled' in restChanges && typeof restChanges.sessionSuggestionEnabled !== 'boolean') {
    delete restChanges.sessionSuggestionEnabled;
  }

  if ('sessionWorkEnabled' in restChanges && typeof restChanges.sessionWorkEnabled !== 'boolean') {
    delete restChanges.sessionWorkEnabled;
  }

  if ('sessionWorkIncludesPinned' in restChanges && typeof restChanges.sessionWorkIncludesPinned !== 'boolean') {
    delete restChanges.sessionWorkIncludesPinned;
  }

  if ('sessionGoalEnabled' in restChanges && typeof restChanges.sessionGoalEnabled !== 'boolean') {
    delete restChanges.sessionGoalEnabled;
  }

  if ('sessionGoalDefaultBudgetEnabled' in restChanges && typeof restChanges.sessionGoalDefaultBudgetEnabled !== 'boolean') {
    delete restChanges.sessionGoalDefaultBudgetEnabled;
  }

  if ('sessionGoalDefaultBudget' in restChanges) {
    const budget = restChanges.sessionGoalDefaultBudget;
    if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) {
      delete restChanges.sessionGoalDefaultBudget;
    }
  }

  if (typeof restChanges.opencodeBinary === 'string') {
    restChanges.opencodeBinary = restChanges.opencodeBinary.trim();
  }

  const persistable = await withSettingsFileLock(OPENCHAMBER_SHARED_SETTINGS_PATH, async () => {
    const snapshot = readSharedSettingsFromDisk(ctx, true);
    const missing = missingGlobalStateSettings(snapshot, ctx);
    const persistedCurrent = { ...missing, ...withoutRetiredSettings(snapshot.document) };
    dropUnorderedSessionCostChanges(persistedCurrent, restChanges);
    const next: Record<string, unknown> = { ...persistedCurrent, ...restChanges };
    for (const key of keysToClear) {
      delete next[key];
    }
    await writeSharedSettingsToDisk(next, snapshot, [...Object.keys(missing), ...Object.keys(restChanges), ...keysToClear]);
    if (ctx?.context && snapshot.preferences.status !== 'unreadable') migratedGlobalState = true;
    return next;
  });
  await ctx?.context?.globalState.update(SETTINGS_KEY, stripDerived(persistable));

  return {
    ...withoutSecretSettings(persistable),
    ...windowSettings,
    opencodeBinary:
      typeof persistable.opencodeBinary === 'string' && persistable.opencodeBinary.length > 0
        ? persistable.opencodeBinary
        : undefined,
  };
};
