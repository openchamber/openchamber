import { z } from 'zod';
import { binding } from '../../native.js';
import { getLayerError, readConfigLayers, writeConfig } from './config-files.js';
import { toPluginEntity } from './config-v2.js';
import { pluginPolicyResource } from './plugin-switches.js';
import type * as API from '../../../contracts/lib/opencode/retired-plugins.js';

const name = '@openchamber/opencode-claude';
const codec = { getLayerError, toPluginEntity, pluginPolicyResource, retired: pluginPolicyResource(name) };
const retire = binding<(api: typeof codec, layers: ReturnType<typeof readConfigLayers>, write: typeof writeConfig) =>
  string[]>('core.retirePlugins');
export const retireReplacedPlugins: typeof API.retireReplacedPlugins = ({
  readLayers = () => readConfigLayers(null), writeLayer = writeConfig,
} = {}) => retire(codec, readLayers(), writeLayer);
const integration = z.object({ data: z.object({ connections: z.array(z.unknown()) }) });
export const connectReplacementProvider: typeof API.connectReplacementProvider = async connection => {
  async function request(connect: boolean) {
    const { directory, fetchImpl = fetch, getOpenCodeAuthHeaders, buildOpenCodeUrl } = connection;
    const headers = new Headers({ 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() });
    if (directory) headers.set('x-opencode-directory', encodeURIComponent(directory));
    const init: RequestInit = { headers, signal: AbortSignal.timeout(30000) };
    if (connect) {
      init.method = 'POST';
      init.body = JSON.stringify({ methodID: 'claude-login' });
    }
    return fetchImpl(buildOpenCodeUrl(`/api/integration/claude-agent${connect ? '/connect/external' : ''}`, ''), init);
  }
  for (let attempt = 1; ; attempt++) {
    const current = await request(false).catch(() => null);
    if (current?.ok) {
      const state = integration.safeParse(await current.json().catch(() => null));
      if (state.data?.data.connections.length) return 'already-connected';
      const response = await request(true);
      if (!response.ok) throw new Error(`OpenCode answered ${response.status} to connecting Claude Agent`);
      return 'connected';
    }
    if (attempt === 90) throw new Error(`Claude Agent did not become available in OpenCode${current ? ` (${current.status})` : ''}`);
    await new Promise(resolve => setTimeout(resolve, connection.retryMs ?? 2000));
  }
};
export const RETIRED_CLAUDE_PLUGIN_KIND = { connected: 'opencode-claude-retired', unconnected: 'opencode-claude-retired-unconnected' };
export const retireClaudePlugin: typeof API.retireClaudePlugin = ({ notify, ...connection }) => {
  try {
    const paths = retireReplacedPlugins();
    if (!paths.length) return;
    for (const path of paths) console.log(`[OpenCode] Removed ${name} from ${path}; Claude runs on the built-in Claude Agent provider`);
  } catch (error) {
    console.warn(`[OpenCode] Could not remove ${name} from the OpenCode config:`, error instanceof Error ? error.message : error);
    return;
  }
  void connectReplacementProvider(connection).then(outcome => {
    console.log(`[OpenCode] Claude Agent replaces the retired opencode-claude plugin (${outcome})`);
    return RETIRED_CLAUDE_PLUGIN_KIND.connected;
  }).catch(error => {
    console.warn('[OpenCode] Could not connect Claude Agent:', error instanceof Error ? error.message : error);
    return RETIRED_CLAUDE_PLUGIN_KIND.unconnected;
  }).then(kind => notify({ kind, tag: 'opencode-claude-retired' }));
};
