import type { SettingsSearchItem } from './search';

export const TOUR_SEARCH_ITEM: SettingsSearchItem = {
  id: 'about.tour',
  page: 'about',
  titleKey: 'tour.replay',
  keywords: ['onboarding', 'welcome', 'introduction'],
  isAvailable: (ctx) => !ctx.isMobile && !ctx.isVSCode && ctx.policyKnown !== false,
};
