import type { SettingsSearchItem } from './search';

export const CHAT_FORMATTING_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'chat.code-block-line-wrap',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.codeBlockLineWrap',
    keywords: ['code', 'wrap', 'line wrap', 'markdown'],
  },
  {
    id: 'chat.table-cell-wrap',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.tableCellWrap',
    descriptionKey: 'settings.openchamber.visual.field.tableCellWrapInfo',
    keywords: ['table', 'wrap', 'cell', 'columns', 'markdown'],
  },
  {
    id: 'chat.message-hyphenation',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.messageHyphenation',
    descriptionKey: 'settings.openchamber.visual.field.messageHyphenationInfo',
    keywords: ['hyphenation', 'wrap', 'words', 'line breaks'],
  },
  {
    id: 'chat.copy-plain-text',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.copyMessagesAsPlainText',
    descriptionKey: 'settings.openchamber.visual.field.copyMessagesAsPlainTextInfo',
    keywords: ['copy', 'clipboard', 'plain text', 'markdown', 'selection'],
  },
];
