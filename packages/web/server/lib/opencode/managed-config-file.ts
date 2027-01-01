import { isDeepStrictEqual } from 'node:util';
import { appendManagedCommand, appendManagedPermissions, appendManagedPolicies, appendManagedPlugin, appendManagedSkills, type ManagedPluginEntry } from './managed-plugin-config.js';
import { managedPermissionRules } from '../agent-tool/runtime.js';
import { isLimitFailoverConfigured } from '../limit-failover/policy.js';
import { isSharingAvailable } from '../share-pages/relay-client.js';
import { materializeSessionTitlePlugin } from './session-title-plugin.js';
import { formatModelSelection } from './config-v2.js';
import { MANAGED_CONFIG_FILE_NAME } from './instance-dir.js';
import { titleModelOf, type TitleModelSettings } from '../small-model/title-model.js';
import { materializePermissionHookPlugin } from '../permission-auto-accept/hook.js';
import { policyFilePaths } from '../enterprise-mode.js';
import { materializeAgentShellPlugin } from '../environment/agent-shell.js';
import { materializeShellDescriptionPlugin } from './shell-description-plugin.js';
export { retireClaudePlugin } from './retired-plugins.js';
import { collectSkillEntriesFromRoots, createExternalPluginBridgeRuntime, registerExternalPluginBridgeRoutes } from './external-plugin-bridge.js';
import { EXTENSION_AUTHORING_COMMAND, materializeAuthoringSkill } from '../guests/agent-context.js';
import { isString } from '../guests/input-guards.js';
import { PLUGIN_SECRETS_DIR_ENV, isPluginSecretMarker } from '../guests/plugin-secret-vault.js';
import type { OpenCodePluginDelivery } from '../guests/opencode-plugin.js';
import type { Application } from '../shared/http-contracts.js';
import type { createAgentToolRuntime } from '../agent-tool/runtime.js';
import type { LimitFailoverConfigurationInput } from '../limit-failover/policy.js';

export interface ManagedConfigSettings extends LimitFailoverConfigurationInput, TitleModelSettings {
  agentControlToolEnabled?: unknown;
  agentScheduleToolEnabled?: unknown;
  agentWebToolEnabled?: unknown;
  agentMemoryToolEnabled?: unknown;
  agentKnowledgeToolEnabled?: unknown;
  agentNotifyToolEnabled?: unknown;
  agentRenderToolEnabled?: unknown;
  agentImageToolEnabled?: unknown;
  agentSecretToolEnabled?: unknown;
  agentUsageToolEnabled?: unknown;
  agentTerminalToolEnabled?: unknown;
  agentActionsToolEnabled?: unknown;
  agentWorkflowToolEnabled?: unknown;
}

export interface ManagedConfigDependencies {
  fsPromises: typeof import('node:fs/promises');
  path: typeof import('node:path');
  instanceDir: string;
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
  agentToolRuntime?: Pick<ReturnType<typeof createAgentToolRuntime>, 'materializePlugin' | 'createChildEnv'> & Partial<Pick<ReturnType<typeof createAgentToolRuntime>, 'ensureBridgeCredentials'>> | null;
  limitFailoverRuntime?: { materializePlugin: (instanceDir?: string) => Promise<string> } | null;
  readSettings: () => ManagedConfigSettings | null | Promise<ManagedConfigSettings | null>;
  listExtensionSkillDirectories?: () => Promise<string[]>;
  listExtensionPluginDirectories?: () => Promise<string[]>;
  listExtensionPlugins?: (revisions: Map<string, string>) => Promise<ManagedPluginEntry[]>;
  openchamberVersion?: string;
  materializeAuthoringCommands?: (targetDir: string) => Promise<Record<string, { description: string; template: string }>>;
  readPluginDenials?: () => Array<{ action: string; resource: string; effect: string }>;
  getOpenCodePluginDelivery?: () => OpenCodePluginDelivery;
  getOpenCodePluginSecretSupport?: () => boolean;
}

interface ManagedConfigFile {
  plugins: ManagedPluginEntry[];
  skills: string[];
  commands: Record<string, { description: string; template: string }>;
  agents?: { title: { model: string } };
  permissions?: ReturnType<typeof managedPermissionRules>;
  policies?: Parameters<typeof appendManagedPolicies>[1];
}

export { MANAGED_CONFIG_FILE_NAME };

const DISABLED_BUILTIN_PLUGINS = ['-opencode.browser', '-opencode.tool.codemode-agents'];

const BUILTIN_IMAGE_PLUGIN = '-opencode.tool.image-generate';

const BUILTIN_AUTOMATION_PLUGIN = '-opencode.tool.automation';

const PLUGIN_RELOAD_GRACE_MS = 5_000;

const withoutPluginSecretMarkers = (entries: ManagedPluginEntry[]): ManagedPluginEntry[] => entries.map((entry) => {
  if (isString(entry)) return entry;
  const options = Object.fromEntries(Object.entries(entry.options).filter(([, value]) => !isPluginSecretMarker(value)));
  return Object.keys(options).length > 0 ? { package: entry.package, options } : entry.package;
});

export const createManagedConfigRuntime = ({
  fsPromises,
  path,
  instanceDir,
  dataDir,
  env = process.env,
  agentToolRuntime = null,
  limitFailoverRuntime = null,
  readSettings,
  listExtensionSkillDirectories = async () => [],
  listExtensionPluginDirectories = async () => [],
  listExtensionPlugins,
  openchamberVersion,
  materializeAuthoringCommands = async () => ({}),
  readPluginDenials = () => [],
  getOpenCodePluginDelivery,
  getOpenCodePluginSecretSupport,
}: ManagedConfigDependencies) => {
  const spacePermissionDefaultFile = env.OPENCHAMBER_SPACE_PERMISSION_DEFAULT_FILE;
  const permissionLimitFiles = spacePermissionDefaultFile ? [...policyFilePaths(), spacePermissionDefaultFile] : undefined;
  let managedDir = instanceDir;
  const extensionRevisions = new Map<string, string>();

  const materializeAuthoring = async (targetDir: string) => {
    const extension = await materializeAuthoringSkill({ fsPromises, instanceDir: targetDir, openchamberVersion });
    const commands = { [EXTENSION_AUTHORING_COMMAND]: extension.command, ...await materializeAuthoringCommands(targetDir) };
    return { skillsRoot: extension.skillsRoot, commands };
  };
  const externalBridge = dataDir && getOpenCodePluginDelivery && agentToolRuntime?.ensureBridgeCredentials
    ? createExternalPluginBridgeRuntime({
      fsPromises,
      path,
      dataDir,
      readSettings,
      ensureCredentials: () => agentToolRuntime.ensureBridgeCredentials?.() ?? null,
      isExternalLocal: () => getOpenCodePluginDelivery() === 'none',
      collectSkillsAndCommands: async () => {
        const authoring = await materializeAuthoring(instanceDir);
        const skillRoots = [authoring.skillsRoot, ...await listExtensionSkillDirectories()];
        const skills = await collectSkillEntriesFromRoots(fsPromises, path, skillRoots);
        const commands = Object.entries(authoring.commands).map(([name, command]) => ({ name, description: command.description, template: command.template }));
        return { skills, commands };
      },
    })
    : null;

  const ownsConfigFile = () => (env.OPENCODE_CONFIG ?? '').trim().length === 0;

  const writeConfigFile = async (targetDir: string, { disabled, directories, extensionPlugins, permissions, policies, skills, commands, titleModel }: Awaited<ReturnType<typeof materializeEnabledPlugins>>) => {
    const filePath = path.join(targetDir, MANAGED_CONFIG_FILE_NAME);
    await fsPromises.mkdir(targetDir, { recursive: true });
    const config: ManagedConfigFile = { plugins: [...disabled, ...directories, ...extensionPlugins], skills, commands };
    if (titleModel) config.agents = { title: { model: titleModel } };
    if (policies.length > 0) config.policies = policies;
    if (permissions.length > 0) config.permissions = permissions;
    const text = `${JSON.stringify(config, null, 2)}\n`;
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      await fsPromises.writeFile(tmp, text, { encoding: 'utf8', mode: 0o600 });
      await fsPromises.rename(tmp, filePath);
    } catch (error) {
      await fsPromises.rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  };

  const materializeEnabledPlugins = async (targetDir: string) => {
    const settings = await Promise.resolve(readSettings()).catch(() => null);
    const includeControl = settings?.agentControlToolEnabled !== false;
    const includeSchedule = settings?.agentScheduleToolEnabled !== false;
    const includeWeb = settings?.agentWebToolEnabled !== false;
    const includeMemory = settings?.agentMemoryToolEnabled === true;
    const includeKnowledge = settings?.agentKnowledgeToolEnabled !== false;
    const includeNotify = settings?.agentNotifyToolEnabled === true;
    const includeRender = settings?.agentRenderToolEnabled !== false;
    const includeShare = includeRender && isSharingAvailable();
    const includeImage = settings?.agentImageToolEnabled === true;
    const includeSecret = settings?.agentSecretToolEnabled !== false;
    const includeUsage = settings?.agentUsageToolEnabled === true;
    const includeTerminal = settings?.agentTerminalToolEnabled === true;
    const includeActions = settings?.agentActionsToolEnabled === true;
    const includeWorkflow = settings?.agentWorkflowToolEnabled === true;

    const directories = [];
    let permissions: ReturnType<typeof managedPermissionRules> = [];
    if (agentToolRuntime && (includeControl || includeSchedule || includeWeb || includeMemory || includeKnowledge || includeNotify || includeRender || includeImage || includeSecret || includeUsage || includeTerminal || includeActions || includeWorkflow)) {
      directories.push(await agentToolRuntime.materializePlugin({ includeControl, includeSchedule, includeWeb, includeMemory, includeKnowledge, includeNotify, includeRender, includeShare, includeImage, includeSecret, includeUsage, includeTerminal, includeActions, includeWorkflow }, targetDir));
      permissions = managedPermissionRules({ includeControl, includeWorkflow });
    }
    if (agentToolRuntime && limitFailoverRuntime && isLimitFailoverConfigured(settings)) {
      directories.push(await limitFailoverRuntime.materializePlugin(targetDir));
    }
    directories.push(await materializePermissionHookPlugin({ fsPromises, path, instanceDir: targetDir, limitFiles: permissionLimitFiles }));
    directories.push(await materializeSessionTitlePlugin({ fsPromises, path, instanceDir: targetDir }));
    directories.push(await materializeAgentShellPlugin({ fsPromises, path, instanceDir: targetDir }));
    const lastDirectory = await materializeShellDescriptionPlugin({ fsPromises, path, instanceDir: targetDir });
    directories.push(lastDirectory);
    const disabled = [
      ...DISABLED_BUILTIN_PLUGINS,
      ...(includeImage ? [BUILTIN_IMAGE_PLUGIN] : []),
      ...(agentToolRuntime && (includeSchedule || includeControl) ? [BUILTIN_AUTOMATION_PLUGIN] : []),
    ];
    const authoring = await materializeAuthoring(targetDir);
    const skills = [authoring.skillsRoot, ...await listExtensionSkillDirectories()];
    const revisions = new Map<string, string>();
    const listedExtensionPlugins: ManagedPluginEntry[] = listExtensionPlugins
      ? await listExtensionPlugins(revisions)
      : await listExtensionPluginDirectories();
    if ([...revisions].some(([id, revision]) => (extensionRevisions.get(id) ?? revision) !== revision)) {
      const now = new Date();
      await fsPromises.utimes(path.join(lastDirectory, 'index.js'), now, now);
    }
    for (const [id, revision] of revisions) extensionRevisions.set(id, revision);
    const extensionPlugins = getOpenCodePluginSecretSupport?.() === false
      ? withoutPluginSecretMarkers(listedExtensionPlugins)
      : listedExtensionPlugins;
    return { disabled, directories, extensionPlugins, permissions, policies: readPluginDenials(), skills, commands: authoring.commands, titleModel: formatModelSelection(titleModelOf(settings)) };
  };

  let writing: Promise<void> | null = null;
  let writeAgain = false;
  let fileMutations: Promise<unknown> = Promise.resolve();
  const writtenExtensionPlugins = new Map<string, ManagedPluginEntry[]>();
  let matchedExtensionPlugins: ManagedPluginEntry[] | undefined;
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  let pluginOptionsChanged = false;
  let closed = false;

  const mutateConfigFile = <T>(operation: () => Promise<T>) => {
    const next = fileMutations.then(operation);
    fileMutations = next.catch(() => {});
    return next;
  };

  const cancelPluginReload = () => {
    clearTimeout(reloadTimer);
    reloadTimer = undefined;
  };

  const schedulePluginReload = (targetDir: string) => {
    cancelPluginReload();
    if (closed || getOpenCodePluginDelivery?.() !== 'file') return;
    const timer = setTimeout(() => {
      void mutateConfigFile(async () => {
        if (reloadTimer !== timer) return;
        reloadTimer = undefined;
        if (closed || managedDir !== targetDir || getOpenCodePluginDelivery?.() !== 'file') return;
        const now = new Date();
        await fsPromises.utimes(path.join(targetDir, MANAGED_CONFIG_FILE_NAME), now, now);
      }).catch(() => {
        console.warn('[OpenCode] Could not notify OpenCode of the managed extension plugin change.');
      });
    }, PLUGIN_RELOAD_GRACE_MS).unref();
    reloadTimer = timer;
  };

  const writeLatestConfigFile = () => {
    if (writing) {
      writeAgain = true;
      return writing;
    }
    writing = mutateConfigFile(async () => {
      do {
        writeAgain = false;
        const targetDir = managedDir;
        const enabled = await materializeEnabledPlugins(targetDir);
        if (!ownsConfigFile()) continue;
        await writeConfigFile(targetDir, enabled);
        const previous = writtenExtensionPlugins.get(targetDir);
        writtenExtensionPlugins.set(targetDir, enabled.extensionPlugins);
        const reload = pluginOptionsChanged || (previous && !isDeepStrictEqual(previous, enabled.extensionPlugins));
        pluginOptionsChanged = false;
        if (reload && managedDir === targetDir) {
          schedulePluginReload(targetDir);
        }
      } while (writeAgain);
    }).finally(() => {
      writing = null;
    });
    return writing;
  };

  const buildManagedChildEnv = async () => {
    managedDir = instanceDir;
    cancelPluginReload();
    const childEnv: Record<string, string> = agentToolRuntime ? agentToolRuntime.createChildEnv() : {};
    if (dataDir && getOpenCodePluginSecretSupport?.() !== false) {
      childEnv[PLUGIN_SECRETS_DIR_ENV] = dataDir;
      if (env.OPENCHAMBER_PLUGIN_KEY_FILE !== undefined) childEnv.OPENCHAMBER_PLUGIN_KEY_FILE = env.OPENCHAMBER_PLUGIN_KEY_FILE;
    }
    if (ownsConfigFile()) {
      await writeLatestConfigFile();
      cancelPluginReload();
      return { ...childEnv, OPENCODE_CONFIG: path.join(instanceDir, MANAGED_CONFIG_FILE_NAME) };
    }
    const enabled = await mutateConfigFile(() => materializeEnabledPlugins(instanceDir));
    let content = env.OPENCODE_CONFIG_CONTENT;
    for (const entry of [...enabled.disabled, ...enabled.directories, ...enabled.extensionPlugins]) {
      content = appendManagedPlugin(content, entry, 'managed plugin');
    }
    if (enabled.policies.length > 0) content = appendManagedPolicies(content, enabled.policies);
    if (agentToolRuntime) content = appendManagedPermissions(content, managedPermissionRules({ includeControl: true, includeWorkflow: true }));
    content = appendManagedSkills(content, enabled.skills);
    for (const [name, command] of Object.entries(enabled.commands)) content = appendManagedCommand(content, name, command);
    return { ...childEnv, OPENCODE_CONFIG_CONTENT: content };
  };

  const managedChildMatches = (previousDir: string) => mutateConfigFile(async () => {
    matchedExtensionPlugins = undefined;
    const files = await fsPromises.readdir(instanceDir, { recursive: true, withFileTypes: true });
    for (const file of files) {
      if (!file.isFile()) continue;
      const relative = path.relative(instanceDir, path.join(file.parentPath, file.name));
      const [current, previous] = await Promise.all([
        fsPromises.readFile(path.join(instanceDir, relative), 'utf8'),
        fsPromises.readFile(path.join(previousDir, relative), 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        }),
      ]);
      if (current !== previous?.replaceAll(`${previousDir}${path.sep}`, `${instanceDir}${path.sep}`)) return false;
    }
    matchedExtensionPlugins = writtenExtensionPlugins.get(instanceDir);
    return true;
  });

  const useManagedChildDirectory = (directory: string) => {
    cancelPluginReload();
    const latest = writtenExtensionPlugins.get(instanceDir);
    const adopted = matchedExtensionPlugins ?? latest;
    matchedExtensionPlugins = undefined;
    if (adopted) writtenExtensionPlugins.set(directory, adopted);
    managedDir = directory;
    if (writing || (adopted && latest && !isDeepStrictEqual(adopted, latest))) {
      writeLatestConfigFile().catch(() => {
        console.warn('[OpenCode] Could not update the adopted OpenCode config.');
      });
    }
  };

  const stopPluginReloads = () => {
    closed = true;
    cancelPluginReload();
  };

  const syncExternalBridge = async () => (externalBridge ? externalBridge.syncBridge() : { active: false });
  const close = async () => {
    stopPluginReloads();
    await externalBridge?.cleanupBridge();
  };
  const readExternalBridgeToken = () => externalBridge?.readActiveToken() ?? null;
  const registerExternalBridgeRoutes = (app: Application, isLoadedIn: (directory: string) => Promise<boolean | null>) => {
    if (!getOpenCodePluginDelivery) return;
    registerExternalPluginBridgeRoutes(app, {
      getBridge: () => externalBridge,
      getDelivery: getOpenCodePluginDelivery,
      isLoadedIn,
    });
  };

  const refreshManagedConfigFile = async ({ pluginOptions = false } = {}) => {
    if (pluginOptions) pluginOptionsChanged = true;
    await externalBridge?.syncBridge().catch(() => {});
    await writeLatestConfigFile();
    return ownsConfigFile() ? { updated: true } : { updated: false, reason: 'external-config' };
  };

  return {
    filePath: path.join(instanceDir, MANAGED_CONFIG_FILE_NAME),
    ownsConfigFile,
    buildManagedChildEnv,
    managedChildMatches,
    useManagedChildDirectory,
    refreshManagedConfigFile,
    syncExternalBridge,
    stopPluginReloads,
    close,
    readExternalBridgeToken,
    registerExternalBridgeRoutes,
  };
};
