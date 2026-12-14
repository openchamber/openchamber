export type PromptHistoryEntry = { text: string; attachments: readonly string[] };

export type PromptHistorySearchPanelState = {
  id: string;
  direction: "ltr" | "rtl";
  history: readonly PromptHistoryEntry[];
  initialQuery: string;
  anchorClearance?: number;
};

export const PROMPT_HISTORY: readonly PromptHistoryEntry[] = [
  { text: "oldest prompt", attachments: [] },
  { text: "Review the release notes draft and shorten every bullet that runs past one line, keeping the user-facing wording", attachments: ["notes.md"] },
  { text: "middle prompt", attachments: ["uk.json", "en.json"] },
  { text: "Перевір переклад налаштувань", attachments: [] },
  { text: "newest full text prompt", attachments: [] },
];

export const PROMPT_HISTORY_REPLACEMENT: readonly PromptHistoryEntry[] = [
  { text: "replacement older", attachments: [] },
  { text: "replacement newest", attachments: [] },
];

export const PROMPT_HISTORY_LIVE_ID = "prompt-history-search-panel-list";
export const PROMPT_HISTORY_FRAME = { width: 480, height: 430 };

export const promptHistorySearchPanelStates: readonly PromptHistorySearchPanelState[] = [
  { id: "prompt-history-search-panel-query", direction: "ltr", history: PROMPT_HISTORY, initialQuery: "full text" },
  { id: "prompt-history-search-panel-several", direction: "ltr", history: PROMPT_HISTORY, initialQuery: "prompt" },
  { id: "prompt-history-search-panel-no-matches", direction: "ltr", history: PROMPT_HISTORY, initialQuery: "absent" },
  { id: "prompt-history-search-panel-empty", direction: "ltr", history: [], initialQuery: "" },
  { id: "prompt-history-search-panel-rtl", direction: "rtl", history: PROMPT_HISTORY, initialQuery: "" },
  { id: "prompt-history-search-panel-clearance-140", direction: "ltr", history: PROMPT_HISTORY, initialQuery: "", anchorClearance: 140 },
  { id: "prompt-history-search-panel-clearance-0", direction: "ltr", history: PROMPT_HISTORY, initialQuery: "", anchorClearance: 0 },
];
