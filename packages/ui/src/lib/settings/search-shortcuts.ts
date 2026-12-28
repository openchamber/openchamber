import { getCustomizableShortcutActions, isShortcutAvailable } from '@/lib/shortcuts';
import type { SettingsSearchItem } from './search';

const KEYWORDS = ['shortcut', 'hotkey', 'keyboard', 'keybinding'];

export const shortcutSearchItemId = (actionId: string): string => `shortcuts.action.${actionId}`;

export const SHORTCUT_SEARCH_ITEMS: readonly SettingsSearchItem[] = getCustomizableShortcutActions()
  .filter((action) => action.category !== 'desktop')
  .map((action) => ({
    id: shortcutSearchItemId(action.id),
    page: 'shortcuts',
    titleKey: action.settingsLabelKey,
    keywords: KEYWORDS,
    isAvailable: (ctx) => isShortcutAvailable(action, ctx.overviewFeatureAvailable ?? false, ctx),
  }));

export type PanelTabSearchSource = { action: { id: string }; label: string };

export const withPanelTabSearchItems = (
  items: readonly SettingsSearchItem[],
  panelTabs: readonly PanelTabSearchSource[],
): SettingsSearchItem[] => {
  const tabItems = panelTabs.map(({ action, label }): SettingsSearchItem => ({
    id: shortcutSearchItemId(action.id),
    page: 'shortcuts',
    literalTitle: label,
    keywords: [...KEYWORDS, ...action.id.split('_'), 'panel', 'tab', 'toggle'],
  }));
  const tabItemIds = new Set(tabItems.map((item) => item.id));
  return [...items.filter((item) => !tabItemIds.has(item.id)), ...tabItems];
};
