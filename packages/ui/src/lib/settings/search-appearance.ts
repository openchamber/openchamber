import type { SettingsSearchItem } from './search';

export const APPEARANCE_SPACING_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'appearance.spacing-density',
    page: 'appearance',
    titleKey: 'settings.openchamber.visual.field.spacingDensity',
    keywords: ['density', 'compact', 'comfortable', 'spacing'],
  },
  {
    id: 'appearance.chat-line-height',
    page: 'appearance',
    titleKey: 'settings.openchamber.visual.field.chatLineHeight',
    keywords: ['chat', 'line height', 'leading', 'spacing', 'messages'],
  },
];
