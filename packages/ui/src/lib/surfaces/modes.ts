export const BUILT_IN_CONTEXT_PANEL_MODES = [
  'diff',
  'walkthrough',
  'file',
  'context',
  'chat',
  'browser',
  'git',
  'pr',
  'notes',
  'terminal',
  'workflows',
  'subagents',
  'pages',
] as const;

type BuiltInContextPanelMode = (typeof BUILT_IN_CONTEXT_PANEL_MODES)[number];
export type PluginContextPanelMode = `plugin:${string}`;
export type ContextPanelMode = BuiltInContextPanelMode | PluginContextPanelMode;

const PLUGIN_MODE = /^plugin:(?:node:([0-9a-f]{12}):)?([a-z][a-z0-9-]*)$/;

const BUILT_IN_MODE_SET = new Set<string>(BUILT_IN_CONTEXT_PANEL_MODES);

export const isPluginContextPanelMode = (mode: string): mode is PluginContextPanelMode => {
  return PLUGIN_MODE.test(mode);
};

export const isContextPanelMode = (mode: string): mode is ContextPanelMode => {
  return BUILT_IN_MODE_SET.has(mode) || isPluginContextPanelMode(mode);
};

export const pluginIdFromMode = (mode: PluginContextPanelMode): string => mode.slice('plugin:'.length);

export const pluginModeFromId = (id: string): PluginContextPanelMode => `plugin:${id}`;

export const machinePluginMode = (nodeId: string, guestId: string): PluginContextPanelMode => `plugin:node:${nodeId}:${guestId}`;

export const machinePluginOf = (mode: string): { nodeId: string; guestId: string } | null => {
  const match = PLUGIN_MODE.exec(mode);
  return match?.[1] ? { nodeId: match[1], guestId: match[2] } : null;
};
