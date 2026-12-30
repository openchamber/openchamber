import React from 'react';
import { machineGuestLabel, guestPanelLabel, useMachineGuestSurfaces } from '@/lib/guests/machine-store';
import { useGuestsStore } from '@/lib/guests/store';
import { enabledGuestSurfaces } from '@/lib/guests/surfaces';
import { useI18n } from '@/lib/i18n';
import {
  getShortcutAction,
  panelTabActionIds,
  panelTabOfAction,
  type CustomizableShortcutAction,
} from '@/lib/shortcuts';
import { isPluginContextPanelMode, machinePluginOf, pluginIdFromMode, type PluginContextPanelMode } from '@/lib/surfaces/modes';
import { CONTEXT_SURFACES } from '@/lib/surfaces/registry';
import { selectWorkflowsSurfaceAvailable } from '@/lib/workflows/availability';
import { useUIStore } from '@/stores/useUIStore';

type PanelTabShortcut = { action: CustomizableShortcutAction; label: string };

const extensionLabel = (mode: PluginContextPanelMode): string => {
  const known = guestPanelLabel(mode);
  if (known) return known;
  const machine = machinePluginOf(mode);
  return machine ? machineGuestLabel(machine.nodeId, machine.guestId) : pluginIdFromMode(mode);
};

export const useShortcutActionLabel = (): ((action: CustomizableShortcutAction) => string) => {
  const { t } = useI18n();
  return React.useCallback((action) => {
    const surfaceId = panelTabOfAction(action.id);
    if (surfaceId === null) return action.settingsLabelKey ? t(action.settingsLabelKey) : action.id;
    if (isPluginContextPanelMode(surfaceId)) return extensionLabel(surfaceId);
    const surface = CONTEXT_SURFACES.find((candidate) => candidate.id === surfaceId);
    if (!surface) return action.id;
    const tab = t(surface.labelKey);
    if (action.id === 'open_notes') {
      return t('settings.openchamber.keyboardShortcuts.panelTabView', { tab, view: t('rightSidebar.contextNotesTodo.tabs.notes') });
    }
    if (action.id === 'open_todos') {
      return t('settings.openchamber.keyboardShortcuts.panelTabView', { tab, view: t('rightSidebar.contextNotesTodo.tabs.todos') });
    }
    return tab;
  }, [t]);
};

export const usePanelTabActions = (): CustomizableShortcutAction[] => {
  const guests = useGuestsStore((state) => state.guests);
  const machineSurfaces = useMachineGuestSurfaces();
  const workflowsAvailable = useUIStore(selectWorkflowsSurfaceAvailable);
  return React.useMemo(() => [
    ...CONTEXT_SURFACES.filter((surface) => workflowsAvailable || surface.id !== 'workflows'),
    ...enabledGuestSurfaces(guests, (path) => path),
    ...machineSurfaces,
  ].flatMap((surface) => panelTabActionIds(surface.id).flatMap((id) => {
    const action = getShortcutAction(id);
    return action?.customizable ? [action] : [];
  })), [guests, machineSurfaces, workflowsAvailable]);
};

export const usePanelTabShortcuts = (): PanelTabShortcut[] => {
  const actionLabel = useShortcutActionLabel();
  const actions = usePanelTabActions();
  return React.useMemo(() => actions.map((action) => ({ action, label: actionLabel(action) })), [actionLabel, actions]);
};
