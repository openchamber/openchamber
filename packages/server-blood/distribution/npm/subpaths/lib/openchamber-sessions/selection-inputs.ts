import { binding } from '../../native.js';
import { parseModelSelection } from '../opencode/config-v2.js';
import { LOCATION_PLUGINS_NOT_READY, waitForPluginList } from '../opencode/location-plugins.js';
import { asNonEmptyString, hasProperties } from '../shared/guards.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import type { fetchSelectionInputs as Fetch } from '../../../contracts/lib/openchamber-sessions/selection-inputs.js';

type Client = Parameters<typeof Fetch>[0]['client'];
type Entries = Awaited<ReturnType<Client['config']['get']>>;
const defaults = binding<(entries: Entries | null, parse: typeof parseModelSelection) =>
  Awaited<ReturnType<typeof Fetch>>['config']>('core.selectionDefaults');
const array = <T>(value: T[]) => Array.isArray(value) ? value : [];
export const fetchSelectionInputs: typeof Fetch = async ({ client, readSettingsFromDiskMigrated }) => {
  const settings = await readSettingsFromDiskMigrated();
  const ready = await waitForPluginList(async signal => {
    const { data } = await client.plugin.list(undefined, { signal });
    if (!Array.isArray(data)) throw new TypeError('The plugin list is unreadable');
    return data;
  }, AbortSignal.timeout(10000));
  let notReadyReason: string | null = ready ? null : LOCATION_PLUGINS_NOT_READY;
  const options = { signal: AbortSignal.timeout(10000) };
  const [models, agents, entries] = await Promise.all([
    client.model.list(undefined, options).then(row => array(row?.data)).catch(error => {
      const fields = controlErrorFields(error);
      if (fields?._tag === 'ServiceUnavailableError' && hasProperties(error) && error.service === 'plugin') {
        notReadyReason ??= asNonEmptyString(fields.message);
      }
      return [];
    }),
    client.agent.list(undefined, options).then(row => array(row?.data)).catch(() => null),
    client.config.get(undefined, options).then(array).catch(() => null),
  ]);
  return { settings, models, agents, config: defaults(entries, parseModelSelection), notReadyReason };
};
