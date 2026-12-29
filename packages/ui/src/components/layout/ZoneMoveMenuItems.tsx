import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useI18n } from '@/lib/i18n';
import { isContextWindow } from '@/lib/contextWindow/role';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { isPluginContextPanelMode, type ContextPanelMode } from '@/lib/surfaces/modes';
import { zoneOfMode, type ContextZone } from '@/lib/workspace/zones';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { sidebarPanelGuest } from '@/lib/guests/surfaces';
import { useZoneHostsStore } from './zoneHosts';

const ZONE_MOVES = [
  { zone: 'left', icon: 'layout-left', labelKey: 'contextPanel.zone.moveLeft' },
  { zone: 'bottom', icon: 'layout-bottom', labelKey: 'contextPanel.zone.moveBottom' },
  { zone: 'right', icon: 'layout-right', labelKey: 'contextPanel.zone.moveRight' },
] as const satisfies readonly { zone: ContextZone; icon: IconName; labelKey: string }[];

const CENTER_MOVE = { zone: 'bottom', icon: 'layout-center', labelKey: 'contextPanel.zone.moveCenter' } as const satisfies { zone: ContextZone; icon: IconName; labelKey: string };

export const ZoneMoveMenuItems: React.FC<{
  mode: ContextPanelMode;
  directory?: string;
  tabId?: string;
  dropdown?: boolean;
}> = ({ mode, directory, tabId, dropdown = false }) => {
  const { t } = useI18n();
  const directoryKey = directory ? normalizeContextPanelDirectoryKey(directory) : '';
  const current = useUIStore((state) => zoneOfMode(state.contextSurfaceZones, mode));
  const slottedTab = useUIStore((state) => {
    const slot = state.sidebarExtension;
    return slot && slot.directory === directoryKey && slot.tab.mode === mode && (!tabId || slot.tab.id === tabId)
      ? slot.tab.id : null;
  });
  const nativeTab = useUIStore((state) => (
    directoryKey && tabId ? state.contextPanelByDirectory[directoryKey]?.tabs.find((tab) => tab.id === tabId) : undefined
  ));
  const hasSidebarHost = useZoneHostsStore((state) => state.sidebarBody !== null);
  const detaching = useContextWindowStore((state) => state.detaching);
  const detached = useContextWindowStore((state) => state.detached);
  const moveContextSurfaceToZone = useUIStore((state) => state.moveContextSurfaceToZone);
  const moveExtensionPanel = useUIStore((state) => state.moveExtensionPanel);
  const inContextWindow = isContextWindow();
  const moves = inContextWindow ? ZONE_MOVES.map((move) => (move.zone === 'bottom' ? CENTER_MOVE : move)) : ZONE_MOVES;
  const Item = dropdown ? DropdownMenuItem : ContextMenuItem;
  return (
    <>
      {moves.filter((move) => slottedTab || move.zone !== current).map((move) => (
        <Item key={move.zone} disabled={Boolean(slottedTab) && detaching} onClick={() => {
          if (slottedTab) moveExtensionPanel({ directory: directoryKey, tabId: slottedTab, to: move.zone });
          else moveContextSurfaceToZone(mode, move.zone);
        }}>
          <Icon name={move.icon} className="me-2 size-4" />
          {t(move.labelKey)}
        </Item>
      ))}
      {nativeTab && !slottedTab && hasSidebarHost && !detached && !inContextWindow && nativeTab.mode === mode && isPluginContextPanelMode(mode) && sidebarPanelGuest(mode, nativeTab.targetDirectory) ? (
        <Item disabled={detaching} onClick={() => moveExtensionPanel({ directory: directoryKey, tabId: nativeTab.id, to: 'sidebar' })}>
          <Icon name="layout-left" className="me-2 size-4" />
          {t('contextPanel.zone.moveSidebar')}
        </Item>
      ) : null}
    </>
  );
};
