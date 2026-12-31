import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createDynamicAgentToolPluginFragment } from '../agent-tool/external-plugin-fragment.js';
import { AGENT_SHELL_PLUGIN_HELPERS, createAgentShellSetupCode } from '../environment/agent-shell.js';
import { waitForWorktreeRemoval } from '../git/service.js';
import { isLimitFailoverConfigured } from '../limit-failover/policy.js';
import { LIMIT_FAILOVER_PLUGIN_HELPERS, createLimitFailoverSetupCode } from '../limit-failover/runtime.js';
import { createPermissionHookPluginHelpers, createPermissionHookSetupCode } from '../permission-auto-accept/hook.js';
import { readProcessInstance } from '../scheduled-tasks/process-instance.js';
import { isSharingAvailable } from '../share-pages/relay-client.js';
import { isRecord, isString } from '../shared/guards.js';
import type { Response } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { CONFIG_READ_ONLY } from './config-files.js';
import { BRIDGE_CONNECTION_PLUGIN_HELPERS } from './external-plugin-connection.js';
import { waitForPluginList } from './location-plugins.js';
import { parseMdContent } from './markdown-files.js';
import { canonicalPluginPath } from './plugin-paths.js';
import { addGlobalPluginEntry, readGlobalPluginEntries, removeGlobalPluginEntry } from './plugins.js';
import { reviewSetup } from './review-plugin.js';
import { SESSION_TITLE_PLUGIN_HELPERS, createSessionTitleSetupCode } from './session-title-plugin.js';
import { SHELL_DESCRIPTION_PLUGIN_HELPERS, createShellDescriptionHookCode } from './shell-description-plugin.js';
import type * as API from '../../../contracts/lib/opencode/external-plugin-bridge.js';
export type * from '../../../contracts/lib/opencode/external-plugin-bridge.js';

export const EXTERNAL_PLUGIN_ID = 'openchamber';
export const EXTERNAL_BRIDGE_FILE_NAME = 'runtime-bridge.json';
export const EXTERNAL_PLUGIN_RPC = { rpcID: EXTERNAL_PLUGIN_ID, method: 'prove' } as const;
const proofOptions = () => ({ signal: AbortSignal.timeout(2000) });
export const isBridgePluginLoaded: typeof API.isBridgePluginLoaded = async (client, token) => {
  const ready = await waitForPluginList(async signal => {
    const { data } = await client.plugin.list(undefined, { signal });
    if (!Array.isArray(data)) throw new TypeError('The plugin list is unreadable');
    return data;
  });
  if (!ready) return null;
  const nonce = randomBytes(18).toString('base64url');
  let output: unknown;
  try {
    const response = await client.rpc.call({ ...EXTERNAL_PLUGIN_RPC, input: { nonce } }, proofOptions());
    output = response.output;
  } catch (error) {
    if (!isRecord(error) || (error.type !== 'rpc.unavailable' && error.type !== 'rpc.method_not_found')) return null;
    const list = await client.plugin.list(undefined, proofOptions()).catch(() => null);
    return !list || list.data.some(row => row.id === EXTERNAL_PLUGIN_ID) ? null : false;
  }
  if (!isRecord(output) || !isString(output.proof)) return false;
  const expected = Buffer.from(createHmac('sha256', token).update(nonce).digest('base64url'));
  const actual = Buffer.from(output.proof);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

function clientParts(path: string) {
  return {
    path, ...createDynamicAgentToolPluginFragment(),
    id: EXTERNAL_PLUGIN_ID, method: EXTERNAL_PLUGIN_RPC.method,
    connection: BRIDGE_CONNECTION_PLUGIN_HELPERS, failover: LIMIT_FAILOVER_PLUGIN_HELPERS,
    permission: createPermissionHookPluginHelpers(), shell: AGENT_SHELL_PLUGIN_HELPERS,
    description: SHELL_DESCRIPTION_PLUGIN_HELPERS, title: SESSION_TITLE_PLUGIN_HELPERS,
    failoverSetup: createLimitFailoverSetupCode({ callbackExpr: 'failoverCallback()' }),
    permissionSetup: createPermissionHookSetupCode({
      callbackExpr: 'permissionCallback()', isActiveExpr: '!process.env.OPENCHAMBER_AGENT_TOOL_URL',
    }),
    titleSetup: createSessionTitleSetupCode({ isActiveExpr: 'Boolean(resolveConnection())' }),
    review: reviewSetup('resolveConnection()', 'Boolean(resolveConnection())'),
    shellSetup: createAgentShellSetupCode({ callbackExpr: 'agentShellCallback()' }),
    descriptionSetup: createShellDescriptionHookCode(),
  };
}
const source = binding<(parts: ReturnType<typeof clientParts>) => string>('core.externalSource');
export const createExternalBridgePluginSource: typeof API.createExternalBridgePluginSource = path => source(clientParts(path));

type Header = ReturnType<typeof parseMdContent>['frontmatter'];
const skill = binding<(id: string, file: string, content: string, header?: Header) => API.ExternalBridgeSkillEntry>('core.externalSkill');
export const collectSkillEntriesFromRoots: typeof API.collectSkillEntriesFromRoots = async (fs, path, roots) => {
  const entries = new Map<string, API.ExternalBridgeSkillEntry>();
  const collect = async (dir: string) => {
    const file = path.join(dir, 'SKILL.md');
    try {
      const raw = await fs.readFile(file, 'utf8');
      const id = path.basename(dir);
      if (entries.has(id)) return;
      const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
      entries.set(id, skill(id, file, match?.[2] ?? raw, match ? parseMdContent(raw, file).frontmatter : undefined));
    } catch { return; }
  };
  for (const root of roots) {
    await collect(root);
    const rows = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const row of rows) if (row.isDirectory()) await collect(path.join(root, row.name));
  }
  return [...entries.values()];
};

type Dependencies = API.ExternalPluginBridgeDependencies;
type Settings = Awaited<ReturnType<Dependencies['readSettings']>>;
type Extras = Pick<API.ExternalBridgePayload, 'skills' | 'commands'>;
const flags = binding<(settings: Settings, sharing: typeof isSharingAvailable) => API.ExternalBridgeToolFlags>('core.externalFlags');
const otherOwner = binding<(owner: JsonValue, pid: number, running?: string | null) => boolean>('core.externalOwner');
const ownerSchema = z.object({ pid: z.number().int().positive(), instance: z.string().nullable() });
const manifest = JSON.stringify({
  name: EXTERNAL_PLUGIN_ID, version: '0.0.0', private: true, type: 'module', exports: { '.': './index.js' },
}, null, 2) + '\n';

export const createExternalPluginBridgeRuntime: typeof API.createExternalPluginBridgeRuntime = ({
  fsPromises: fs, path, dataDir, pid = process.pid, readSettings, ensureCredentials, isExternalLocal, collectSkillsAndCommands,
}) => {
  const pluginDirectory = path.join(dataDir, 'plugins', EXTERNAL_PLUGIN_ID);
  const bridgeFilePath = path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME);
  let token: string | null = null;
  let installed = false;
  let stopped = false;
  let again = false;
  let pending: Promise<{ active: boolean }> | undefined;
  let advertised: Extras = { skills: [], commands: [] };
  async function write(file: string, text: string) {
    const temp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(3).toString('hex')}`;
    try {
      await fs.writeFile(temp, text, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  async function materializePlugin() {
    await fs.mkdir(pluginDirectory, { recursive: true });
    const files = { 'package.json': manifest, 'index.js': createExternalBridgePluginSource(bridgeFilePath) };
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(pluginDirectory, name);
      if (await fs.readFile(file, 'utf8').catch(() => null) !== text) await write(file, text);
    }
    installed = true;
    return pluginDirectory;
  }
  const readOwner = (): Promise<JsonValue> => fs.readFile(bridgeFilePath, 'utf8').then(raw => JSON.parse(raw)).catch(() => null);
  async function unlink() {
    token = null;
    if (!otherOwner(await readOwner(), pid)) await fs.rm(bridgeFilePath, { force: true }).catch(() => undefined);
  }
  async function sync() {
    const inactive = { active: false };
    if (stopped) return inactive;
    if (!isExternalLocal()) {
      await unlink();
      return inactive;
    }
    const owner = ownerSchema.safeParse(await readOwner()).data;
    if (owner && otherOwner(owner, pid)) {
      const running = await readProcessInstance(owner.pid).catch(() => undefined);
      if (otherOwner(owner, pid, running)) {
        token = null;
        return inactive;
      }
    }
    const credentials = ensureCredentials();
    if (!credentials) return inactive;
    if (!installed) await materializePlugin();
    const settings = await Promise.resolve(readSettings()).catch(() => null);
    if (stopped) return inactive;
    const connection = {
      version: 1, pid, instance: await readProcessInstance(pid).catch(() => null),
      url: credentials.url, token: credentials.token,
      failoverEnabled: isLimitFailoverConfigured(settings), tools: flags(settings, isSharingAvailable),
    } as const;
    async function publish(extras: Extras) {
      await write(bridgeFilePath, JSON.stringify({ ...connection, ...extras }, null, 2) + '\n');
      advertised = extras;
    }
    await fs.mkdir(dataDir, { recursive: true });
    if (stopped) return inactive;
    await publish(advertised);
    token = credentials.token;
    const extras = await collectSkillsAndCommands?.().catch(() => null) ?? { skills: [], commands: [] };
    if (stopped) return inactive;
    if (!isDeepStrictEqual(extras, advertised)) await publish(extras);
    return { active: true };
  }
  async function drain() {
    let result;
    do {
      again = false;
      result = await sync();
    } while (again && !stopped);
    return result;
  }
  return {
    pluginDirectory, bridgeFilePath, materializePlugin,
    isActive: () => token !== null,
    readActiveToken: () => token,
    syncBridge() {
      if (stopped) return Promise.resolve({ active: false });
      if (pending) again = true;
      return pending ??= drain().finally(() => { pending = undefined; });
    },
    async cleanupBridge() {
      stopped = true;
      await pending?.catch(() => undefined);
      await unlink();
    },
  };
};

type Refusal = { error: 'config-invalid'; message?: string } | { error: 'config-read-only'; path: string };
interface ConfigFailure { code?: unknown; path?: unknown; message?: unknown }
const refusal = binding<(error: ConfigFailure, readOnly: string) => Refusal | null>('core.externalRefusal');
const unavailable = (res: Response) =>
  res.status(503).json({ error: 'unavailable', message: 'OpenChamber plugin bridge is not ready.' });
const failed = (res: Response, cause: ConfigFailure | null) =>
  res.status(500).json({ error: 'write-failed', message: isString(cause?.message) ? cause.message : 'Failed to write the OpenCode config.' });

export const registerExternalPluginBridgeRoutes: typeof API.registerExternalPluginBridgeRoutes = (app, {
  getBridge, getDelivery, isLoadedIn = async () => null, waitForRemoval = waitForWorktreeRemoval,
  addGlobalEntry = addGlobalPluginEntry, readGlobalEntries = readGlobalPluginEntries, removeGlobalEntry = removeGlobalPluginEntry,
}) => {
  const route = '/api/config/external-opencode-plugin';
  app.get(route, async (req, res) => {
    const bridge = getBridge();
    const delivery = getDelivery();
    const pluginPath = bridge?.pluginDirectory ?? null;
    let globalConfigPath: string | null = null;
    let inGlobalConfig = false;
    if (pluginPath) {
      try {
        const { path, targets } = readGlobalEntries();
        inGlobalConfig = targets.includes(canonicalPluginPath(pluginPath));
        globalConfigPath = path;
      } catch { globalConfigPath = null; }
    }
    const bridgeActive = bridge?.isActive() ?? false;
    const directory = isString(req.query?.directory) ? req.query.directory.trim() : '';
    const loadedInDirectory = delivery === 'none' && bridgeActive && directory
      ? await waitForRemoval(directory).then(() => isLoadedIn(directory)).catch(() => null) : null;
    res.json({ delivery, pluginPath, globalConfigPath, inGlobalConfig, bridgeActive, loadedInDirectory });
  });
  app.post(`${route}/global-config`, async (_req, res) => {
    try {
      const bridge = getBridge();
      if (!bridge) return unavailable(res);
      const delivery = getDelivery();
      if (delivery !== 'none' && delivery !== 'restart') return res.status(409).json({ error: 'not-needed', delivery });
      await bridge.materializePlugin();
      let written;
      try { written = addGlobalEntry(bridge.pluginDirectory); }
      catch (error) {
        const reason = isRecord(error) && refusal(error, CONFIG_READ_ONLY);
        if (reason) return res.status(409).json(reason);
        throw error;
      }
      await bridge.syncBridge().catch(() => undefined);
      return res.json({ path: written.path, added: written.added, pluginPath: bridge.pluginDirectory });
    } catch (error) {
      console.error('Failed to add OpenChamber plugin to global OpenCode config:', error);
      return failed(res, isRecord(error) ? error : null);
    }
  });
  app.delete(`${route}/global-config`, (_req, res) => {
    try {
      const bridge = getBridge();
      if (!bridge) return unavailable(res);
      let written;
      try { written = removeGlobalEntry(bridge.pluginDirectory); }
      catch (error) {
        const reason = isRecord(error) && refusal(error, CONFIG_READ_ONLY);
        if (reason) return res.status(409).json(reason);
        throw error;
      }
      return res.json({ path: written.path, removed: written.removed });
    } catch (error) {
      console.error('Failed to remove OpenChamber plugin from global OpenCode config:', error);
      return failed(res, isRecord(error) ? error : null);
    }
  });
};
