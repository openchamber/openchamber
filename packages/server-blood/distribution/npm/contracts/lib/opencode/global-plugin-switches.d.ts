import { writeConfig } from './config-files.js';
import type { OpenCodeConfigLayers } from './config-files.js';
import type { PluginSwitchStore } from './plugin-switches.js';
export declare const createGlobalConfigPluginSwitchStore: ({ readLayers, writeLayer, }?: {
    readLayers?: () => OpenCodeConfigLayers;
    writeLayer?: typeof writeConfig;
}) => PluginSwitchStore;
export declare const createAdaptivePluginSwitchStore: ({ managedStore, globalStore, isGlobalMode, }: {
    managedStore: PluginSwitchStore;
    globalStore: PluginSwitchStore;
    isGlobalMode: () => boolean;
}) => PluginSwitchStore;
