import type { SettingsSearchItem } from './search';

export const CHAT_PROMPT_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  {
    id: 'chat.sticky-user-header',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.stickyUserHeader',
    keywords: ['sticky', 'pin', 'prompt', 'header', 'user messages'],
  },
  {
    id: 'chat.prompt-navigator',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.promptNavigatorEnabled',
    keywords: ['prompt', 'navigator', 'navigation', 'timeline', 'scroll'],
  },
  {
    id: 'chat.auto-expand-questions',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.autoExpandAnsweredQuestions',
    descriptionKey: 'settings.openchamber.visual.field.autoExpandAnsweredQuestionsInfo',
    keywords: ['question', 'questions', 'answer', 'answers', 'expand', 'open', 'transcript'],
  },
  {
    id: 'chat.questions-in-prompt-selector',
    page: 'chat',
    titleKey: 'settings.openchamber.visual.field.questionsInPromptSelector',
    descriptionKey: 'settings.openchamber.visual.field.questionsInPromptSelectorInfo',
    keywords: ['question', 'questions', 'prompt selector', 'navigator', 'timeline'],
  },
];
