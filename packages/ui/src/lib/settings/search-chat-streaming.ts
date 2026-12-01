import type { SettingsSearchItem } from './search';

export const CHAT_STREAMING_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'chat.streaming-auto-follow',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.streamingAutoFollow',
    descriptionKey: 'settings.openchamber.visual.field.streamingAutoFollowInfo',
    keywords: ['autoscroll', 'auto-scroll', 'follow', 'stick to bottom', 'streaming'],
  },
  {
    id: 'chat.streaming-smooth-follow',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.streamingSmoothFollow',
    descriptionKey: 'settings.openchamber.visual.field.streamingSmoothFollowInfo',
    keywords: ['smooth', 'scroll', 'glide', 'animation', 'follow', 'streaming'],
  },
];
