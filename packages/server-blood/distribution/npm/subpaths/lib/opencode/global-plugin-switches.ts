import { binding } from '../../native.js';
import { getLayerError, readConfigLayers, writeConfig, type OpenCodeConfigLayers } from './config-files.js';
import type { PluginDenial } from './plugin-switches.js';
import type * as API from '../../../contracts/lib/opencode/global-plugin-switches.js';

function sources(layers: OpenCodeConfigLayers) {
  const { userPath, userOverridePath } = layers.paths;
  const list = [{ path: userPath, config: layers.userConfig, error: getLayerError(layers, userPath) }];
  if (userOverridePath) list.push({ path: userOverridePath, config: layers.userOverrideConfig, error: getLayerError(layers, userOverridePath) });
  return list;
}
type Sources = ReturnType<typeof sources>;
const policies = binding<{
  (layers: Sources, mode: 'read'): string[];
  (layers: Sources, mode: 'denials'): PluginDenial[];
  (layers: Sources, mode: 'set', resource: string, enabled: boolean, write: typeof writeConfig): boolean;
}>('core.pluginLayers');
export const createGlobalConfigPluginSwitchStore: typeof API.createGlobalConfigPluginSwitchStore = ({
  readLayers = () => readConfigLayers(null), writeLayer = writeConfig,
} = {}) => ({
  get filePath() {
    try { return readLayers().paths.userPath; } catch { return ''; }
  },
  read() {
    try { return { ok: true, resources: policies(sources(readLayers()), 'read') }; }
    catch (error) { return { ok: false, error }; }
  },
  set: (resource, enabled) => ({ changed: policies(sources(readLayers()), 'set', resource, enabled, writeLayer) }),
  denials() {
    try { return policies(sources(readLayers()), 'denials'); } catch { return []; }
  },
});
export const createAdaptivePluginSwitchStore: typeof API.createAdaptivePluginSwitchStore = ({ managedStore, globalStore, isGlobalMode }) => {
  const store = () => isGlobalMode() ? globalStore : managedStore;
  return {
    get filePath() { return store().filePath; },
    read: () => store().read(),
    set: (resource, enabled) => store().set(resource, enabled),
    denials: () => store().denials(),
  };
};
