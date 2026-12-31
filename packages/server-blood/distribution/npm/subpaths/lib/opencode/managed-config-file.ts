import * as external from './external-plugin-bridge.js';
import { managedPermissionRules } from '../agent-tool/gated-tools.js';
import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import type { createManagedConfigRuntime as Create } from '../../../contracts/lib/opencode/managed-config-file.js';
import type { ManagedPluginEntry } from './managed-plugin-config.js';
import * as config from './managed-plugin-config.js';
import { MANAGED_CONFIG_FILE_NAME } from './instance-dir.js';
import { formatModelSelection } from './config-v2.js';
import { titleModelOf } from '../small-model/title-model.js';
import { isSharingAvailable } from '../share-pages/relay-client.js';
import { isLimitFailoverConfigured } from '../limit-failover/policy.js';
import { policyFilePaths } from '../enterprise-mode.js';
import { materializeSessionTitlePlugin } from './session-title-plugin.js';
import { materializeShellDescriptionPlugin } from './shell-description-plugin.js';
import { materializeAgentShellPlugin } from '../environment/agent-shell.js';
import { materializePermissionHookPlugin } from '../permission-auto-accept/hook.js';
import { EXTENSION_AUTHORING_COMMAND, materializeAuthoringSkill } from '../guests/agent-context.js';
import { PLUGIN_SECRETS_DIR_ENV, isPluginSecretMarker } from '../guests/plugin-secret-vault.js';
export { MANAGED_CONFIG_FILE_NAME };
export { retireClaudePlugin } from './retired-plugins.js';

const io = { ...config, isSharingAvailable, isLimitFailoverConfigured, isDeepStrictEqual, formatModelSelection,
  titleModelOf, managedPermissionRules, PLUGIN_SECRETS_DIR_ENV, isPluginSecretMarker };
const managed = binding<<T>(ports: typeof io, operation: string, ...args: unknown[]) => T>('config.managed');
type Options = Parameters<NonNullable<Parameters<typeof Create>[0]['agentToolRuntime']>['materializePlugin']>[0];
type Plan = { options: Options | null; failover: boolean; disabled: string[] };
type Plugins = ManagedPluginEntry[];

export const createManagedConfigRuntime: typeof Create = ({
  fsPromises: fs, path, instanceDir, dataDir, env = process.env, readSettings, agentToolRuntime: agent,
  limitFailoverRuntime, listExtensionPlugins, listExtensionPluginDirectories = async () => [],
  listExtensionSkillDirectories = async () => [], openchamberVersion, materializeAuthoringCommands = async () => ({}),
  readPluginDenials = () => [], getOpenCodePluginDelivery: delivery, getOpenCodePluginSecretSupport: secretSupport,
}) => {
  const file = (directory: string) => path.join(directory, MANAGED_CONFIG_FILE_NAME);
  const ownsConfigFile = () => !(env.OPENCODE_CONFIG ?? '').trim();
  const policy = env.OPENCHAMBER_SPACE_PERMISSION_DEFAULT_FILE;
  const limitFiles = policy ? [...policyFilePaths(), policy] : undefined;
  const author = async (target: string) => {
    const skill = await materializeAuthoringSkill({ fsPromises: fs, instanceDir: target, openchamberVersion });
    const commands = { [EXTENSION_AUTHORING_COMMAND]: skill.command, ...await materializeAuthoringCommands(target) };
    return { commands, skills: [skill.skillsRoot, ...await listExtensionSkillDirectories()] };
  };
  const bridge = dataDir && delivery && agent?.ensureBridgeCredentials ? external.createExternalPluginBridgeRuntime({
    fsPromises: fs, path, dataDir, readSettings, ensureCredentials: () => agent.ensureBridgeCredentials?.() ?? null,
    isExternalLocal: () => delivery() === 'none',
    async collectSkillsAndCommands() {
      const entries = await author(instanceDir);
      const skills = await external.collectSkillEntriesFromRoots(fs, path, entries.skills);
      const commands = Object.entries(entries.commands).map(([name, { description, template }]) => ({ name, description, template }));
      return { skills, commands };
    },
  }) : null;

  async function materialize(target: string) {
    const settings = await Promise.resolve(readSettings()).catch(() => null);
    const { options, disabled, failover } = managed<Plan>(io, 'plan', settings, agent, limitFailoverRuntime);
    const directories: string[] = [];
    let permissions: ReturnType<typeof managedPermissionRules> = [];
    if (agent && options) {
      directories.push(await agent.materializePlugin(options, target));
      permissions = managedPermissionRules({ includeWorkflow: options.includeWorkflow, includeControl: options.includeControl });
    }
    if (failover && limitFailoverRuntime) directories.push(await limitFailoverRuntime.materializePlugin(target));
    const params = { fsPromises: fs, path, instanceDir: target };
    directories.push(await materializePermissionHookPlugin({ ...params, limitFiles }));
    for (const write of [materializeSessionTitlePlugin, materializeAgentShellPlugin, materializeShellDescriptionPlugin]) {
      directories.push(await write(params));
    }
    const entries = await author(target);
    const listed = await (listExtensionPlugins ?? listExtensionPluginDirectories)();
    const extensionPlugins = managed<Plugins>(io, 'plugins', listed, secretSupport?.());
    const document = managed<object>(io, 'document', { ...entries, extensionPlugins, settings, permissions,
      policies: readPluginDenials(), directories, disabled });
    return { document, extensionPlugins };
  }

  const state = {
    initial: instanceDir, directory: instanceDir, written: new Map<string, Plugins>(), delivery,
    writing: null as Promise<void> | null, repeat: false, matched: undefined as Plugins | undefined,
    changed: false, closed: false,
  };
  let tail: Promise<unknown> = Promise.resolve();
  const serialized = <T>(action: () => Promise<T>) => {
    const pending = tail.then(action);
    tail = pending.catch(() => {});
    return pending;
  };
  let timer: NodeJS.Timeout | undefined;
  const cancel = () => { clearTimeout(timer); timer = undefined; };
  const stopPluginReloads = () => { state.closed = true; cancel(); };
  const notify = (target: string) => {
    cancel();
    if (!managed<boolean>(io, 'reload', state, target)) return;
    const current = setTimeout(() => {
      void serialized(async () => {
        if (timer !== current) return;
        timer = undefined;
        if (!managed<boolean>(io, 'reload', state, target)) return;
        const now = new Date();
        await fs.utimes(file(target), now, now);
      }).catch(() => console.warn('[OpenCode] Could not notify OpenCode of the managed extension plugin change.'));
    }, 5000).unref();
    timer = current;
  };
  function flush() {
    const active = managed<Promise<void> | null>(io, 'start', state);
    if (active) return active;
    state.writing = serialized(async () => {
      do {
        const target = managed<string>(io, 'next', state);
        const { document, extensionPlugins } = await materialize(target);
        if (!ownsConfigFile()) continue;
        const destination = file(target);
        await fs.mkdir(target, { recursive: true });
        const temp = `${destination}.tmp-${process.pid}-${Date.now()}`;
        try {
          await fs.writeFile(temp, `${JSON.stringify(document, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
          await fs.rename(temp, destination);
        } catch (error) {
          await fs.rm(temp, { force: true }).catch(() => {});
          throw error;
        }
        if (managed<boolean>(io, 'written', state, target, extensionPlugins)) notify(target);
      } while (state.repeat);
    }).finally(() => { state.writing = null; });
    return state.writing;
  }
  return {
    filePath: file(instanceDir), ownsConfigFile,
    async buildManagedChildEnv() {
      state.directory = instanceDir;
      cancel();
      const base = agent ? agent.createChildEnv() : {};
      const child = managed<Record<string, string>>(io, 'env', base, dataDir, dataDir && secretSupport?.(), env);
      if (ownsConfigFile()) {
        await flush();
        cancel();
        return { ...child, OPENCODE_CONFIG: file(instanceDir) };
      }
      const { document } = await serialized(() => materialize(instanceDir));
      return { ...child, OPENCODE_CONFIG_CONTENT: managed<string>(io, 'content', document, env.OPENCODE_CONFIG_CONTENT, agent) };
    },
    managedChildMatches: previous => serialized(async () => {
      state.matched = undefined;
      for (const entry of await fs.readdir(instanceDir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const relative = path.relative(instanceDir, path.join(entry.parentPath, entry.name));
        const [newText, oldText] = await Promise.all([
          fs.readFile(path.join(instanceDir, relative), 'utf8'),
          fs.readFile(path.join(previous, relative), 'utf8').catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return null;
          }),
        ]);
        if (newText !== oldText?.replaceAll(previous + path.sep, instanceDir + path.sep)) return false;
      }
      return managed<boolean>(io, 'matched', state);
    }),
    useManagedChildDirectory(directory) {
      cancel();
      if (managed<boolean>(io, 'adopt', state, directory)) {
        void flush().catch(() => console.warn('[OpenCode] Could not update the adopted OpenCode config.'));
      }
    },
    async refreshManagedConfigFile({ pluginOptions = false } = {}) {
      if (pluginOptions) state.changed = true;
      await bridge?.syncBridge().catch(() => {});
      await flush();
      return ownsConfigFile() ? { updated: true } : { updated: false, reason: 'external-config' };
    },
    syncExternalBridge: async () => bridge ? bridge.syncBridge() : { active: false },
    stopPluginReloads,
    async close() { stopPluginReloads(); await bridge?.cleanupBridge(); },
    readExternalBridgeToken: () => bridge?.readActiveToken() ?? null,
    registerExternalBridgeRoutes(app, isLoadedIn) {
      if (delivery) external.registerExternalPluginBridgeRoutes(app, { getBridge: () => bridge, getDelivery: delivery, isLoadedIn });
    },
  };
};
