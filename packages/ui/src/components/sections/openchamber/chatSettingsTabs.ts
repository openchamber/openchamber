import { create } from 'zustand';

export type ChatSettingsTab = 'messages' | 'composer' | 'assistance';

export const useChatSettingsTabStore = create<{
  tab: ChatSettingsTab;
  setTab: (tab: ChatSettingsTab) => void;
}>((set) => ({
  tab: 'messages',
  setTab: (tab) => set({ tab }),
}));

const SEARCH_TARGET_TABS = new Map<string, ChatSettingsTab>([
  ['chat.reasoning', 'messages'],
  ['chat.reasoning-traces', 'messages'],
  ['chat.tool-file-icons', 'messages'],
  ['chat.keep-earlier-replies', 'messages'],
  ['chat.keep-step-notes', 'messages'],
  ['chat.expand-all-steps', 'messages'],
  ['chat.changed-files', 'messages'],
  ['chat.message-appearance', 'messages'],
  ['chat.width', 'messages'],
  ['chat.prompt-navigator', 'messages'],
  ['chat.collapsible-user-messages', 'messages'],
  ['chat.sticky-user-header', 'messages'],
  ['chat.inline-assistant-actions', 'messages'],
  ['chat.selection-quick-replies', 'composer'],
  ['chat.user-message-rendering', 'messages'],
  ['chat.mermaid-rendering', 'messages'],
  ['chat.diff-layout', 'messages'],
  ['chat.code-block-line-wrap', 'messages'],
  ['chat.table-cell-wrap', 'messages'],
  ['chat.copy-plain-text', 'messages'],
  ['chat.image-export', 'messages'],
  ['chat.message-search', 'messages'],
  ['chat.message-search-enabled', 'messages'],
  ['chat.composer', 'composer'],
  ['chat.enter-to-send', 'composer'],
  ['chat.mobile-return-key-sends', 'composer'],
  ['chat.follow-up-behavior', 'composer'],
  ['chat.questions-placement', 'composer'],
  ['chat.large-text-paste', 'composer'],
  ['chat.document-attach', 'composer'],
  ['chat.subagent-read-only-banner', 'composer'],
  ['chat.attachment-save-mode', 'composer'],
  ['chat.keep-model-on-agent-switch', 'composer'],
  ['chat.spellcheck', 'composer'],
  ['chat.snippet-picker', 'composer'],
  ['chat.input-history-scope', 'composer'],
  ['chat.input-history-limit', 'composer'],
  ['chat.session-assistance', 'assistance'],
  ['chat.draft-starters-visible', 'assistance'],
  ['chat.session-recap', 'assistance'],
  ['chat.lead-model-approval', 'assistance'],
  ['chat.leads', 'assistance'],
  ['sessions.lead-auto-compact', 'assistance'],
  ['chat.session-suggestion', 'assistance'],
  ['chat.session-review-offer', 'assistance'],
  ['chat.session-goal', 'assistance'],
  ['chat.session-goal-checker', 'assistance'],
  ['chat.session-goal-max-turns', 'assistance'],
  ['chat.session-goal-audit-timeout', 'assistance'],
  ['chat.session-goal-budget', 'assistance'],
]);

export const chatSettingsTabForSearchTarget = (id: string): ChatSettingsTab | null => SEARCH_TARGET_TABS.get(id) ?? null;

export const chatSettingsTabAnchors = (tab: ChatSettingsTab): string[] =>
  [...SEARCH_TARGET_TABS].filter(([, owner]) => owner === tab).map(([id]) => id);
