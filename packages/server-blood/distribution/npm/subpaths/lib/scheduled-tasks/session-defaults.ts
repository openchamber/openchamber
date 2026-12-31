import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/session-defaults.js';
import { mayBeReloading } from '../openchamber-sessions/catalog-reload.js';
import { isAutoModel } from '../routing/defaults.js';
import { readChatsDefaults } from './chats-scope.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { waitForLocationPlugins } from '../opencode/location-plugins.js';
export type { SessionDefaultSettings } from '../../../contracts/lib/scheduled-tasks/session-defaults.js';

type Selection = ReturnType<typeof API.resolveSessionDefaults>;
const defaults = binding<(input: Parameters<typeof API.resolveSessionDefaults>[0], auto: typeof isAutoModel, reloading: typeof mayBeReloading) => Selection>('mqSchedule.defaults');
const select = binding<(input: Selection | Parameters<typeof API.resolveRunSelection>[0] | null) => Selection>('mqSchedule.selection');
const listed = binding<(response: Awaited<ReturnType<Parameters<typeof API.assertAgentAvailable>[0]['agent']['list']>>, agent: string, retry: boolean) => boolean | null>('mqSchedule.agentLookup');
export const resolveSessionDefaults: typeof API.resolveSessionDefaults = input => defaults(input, isAutoModel, mayBeReloading);
export const readModelCatalog: typeof API.readModelCatalog = client => client.model.list(undefined, { signal: AbortSignal.timeout(10000) })
  .then(value => Array.isArray(value?.data) ? value.data : null).catch(() => null);
export const assertAgentAvailable: typeof API.assertAgentAvailable = async (client, agent) => {
  if (!agent) return;
  const read = (retry: boolean) => client.agent.list(undefined, { signal: AbortSignal.timeout(10000) })
    .then(value => listed(value, agent, retry)).catch(() => null);
  if (await read(false) === false && await waitForLocationPlugins(client) && await read(true) === false) {
    throw new OpenChamberControlError(`Agent '${agent}' is not available in this task's project`, 422);
  }
};
export const resolveRunSelection: typeof API.resolveRunSelection = async (execution, client, read, logger) => {
  if (!execution.useDefaults) return select(execution);
  try { return select(read ? await read(await readModelCatalog(client)) : null); }
  catch (error) {
    logger.warn?.('[scheduled-tasks] session defaults unavailable, using OpenCode defaults:', controlErrorFields(error)?.message ?? error);
    return select(null);
  }
};
export const createReadSessionDefaults: typeof API.createReadSessionDefaults = ({ readSettings, sanitizeProjects, chatsScopeID }) => async (id, catalog = null) => {
  const settings = await readSettings() ?? null;
  const project = id === chatsScopeID ? readChatsDefaults(settings) : sanitizeProjects(settings?.projects || [])?.find(entry => entry.id === id) ?? null;
  return resolveSessionDefaults({ settings, project, catalog });
};
