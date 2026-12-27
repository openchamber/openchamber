import type { SettingsSearchItem } from './search';

export const LOCALE_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'appearance.language',
    page: 'appearance',
    titleKey: 'settings.appearance.language.label',
    descriptionKey: 'settings.appearance.language.description',
    keywords: ['locale', 'translation', 'ui language'],
  },
  {
    id: 'appearance.time-format',
    page: 'appearance',
    titleKey: 'settings.openchamber.visual.field.timeFormat',
    keywords: ['clock', '12h', '24h'],
  },
  {
    id: 'appearance.week-start',
    page: 'appearance',
    titleKey: 'settings.openchamber.visual.field.weekStartsOn',
    keywords: ['calendar', 'monday', 'sunday'],
  },
];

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

export const HOSTED_FONT_SEARCH_ITEMS = [{
  id: 'appearance.hosted-fonts',
  page: 'appearance',
  titleKey: 'settings.openchamber.visual.hostedFonts.title',
  descriptionKey: 'settings.openchamber.visual.hostedFonts.description',
  keywords: ['font', 'server', 'upload', 'woff', 'woff2', 'ttf', 'otf'],
  isAvailable: (ctx) => !ctx.isVSCode,
}] as const satisfies readonly SettingsSearchItem[];
