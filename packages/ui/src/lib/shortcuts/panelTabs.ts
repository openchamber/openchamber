import { isPluginContextPanelMode } from '@/lib/surfaces/modes';
import { CONTEXT_SURFACES, type ContextSurfaceId } from '@/lib/surfaces/registry';
import { UNASSIGNED_SHORTCUT } from './bindings';
import type { SHORTCUT_SCHEMA } from './config';

type SchemaActionId = (typeof SHORTCUT_SCHEMA)[number]['id'];
export type PanelTabActionId = `panel_tab:${string}`;

export type PanelTabShortcutAction = {
  id: PanelTabActionId;
  defaultBinding: typeof UNASSIGNED_SHORTCUT;
  customizable: true;
  category: 'panelTabs';
  settingsLabelKey?: undefined;
};

const PREFIX = 'panel_tab:';

const SCHEMA_ACTIONS: ReadonlyMap<string, readonly SchemaActionId[]> = new Map<ContextSurfaceId, readonly SchemaActionId[]>([
  ['context', ['show_context_usage']],
  ['git', ['open_git_panel']],
  ['terminal', ['toggle_terminal']],
  ['notes', ['open_notes', 'open_todos']],
]);

const BUILT_IN_TABS: ReadonlyMap<string, ContextSurfaceId> = new Map(
  CONTEXT_SURFACES.filter((surface) => !SCHEMA_ACTIONS.has(surface.id)).map((surface) => [surface.id, surface.id]),
);

const SURFACE_BY_SCHEMA_ACTION: ReadonlyMap<string, ContextSurfaceId> = new Map(
  CONTEXT_SURFACES.flatMap((surface) => (SCHEMA_ACTIONS.get(surface.id) ?? []).map((id) => [id, surface.id] as const)),
);

export const panelTabActionIds = (surfaceId: ContextSurfaceId): readonly (SchemaActionId | PanelTabActionId)[] => (
  SCHEMA_ACTIONS.get(surfaceId) ?? [`${PREFIX}${surfaceId}` as const]
);

export const panelTabOfAction = (actionId: string): ContextSurfaceId | null => {
  const schemaSurface = SURFACE_BY_SCHEMA_ACTION.get(actionId);
  if (schemaSurface) return schemaSurface;
  if (!actionId.startsWith(PREFIX)) return null;
  const surfaceId = actionId.slice(PREFIX.length);
  return isPluginContextPanelMode(surfaceId) ? surfaceId : BUILT_IN_TABS.get(surfaceId) ?? null;
};

export const isPanelTabActionId = (actionId: string): actionId is PanelTabActionId => (
  actionId.startsWith(PREFIX) && panelTabOfAction(actionId) !== null
);

export const panelTabAction = (id: PanelTabActionId): PanelTabShortcutAction => ({
  id,
  defaultBinding: UNASSIGNED_SHORTCUT,
  customizable: true,
  category: 'panelTabs',
});

export const savedPanelTabActionIds = (overrides?: Record<string, string>): PanelTabActionId[] => (
  Object.keys(overrides ?? {}).filter(isPanelTabActionId)
);
