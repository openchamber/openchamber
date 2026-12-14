export type ChatQuoteMarkPopoverState = { id: string; direction: "ltr" | "rtl"; comment: string; editing: boolean };

export const CHAT_QUOTE_FRAME = { width: 460, height: 200 };
export const CHAT_QUOTE_ANCHOR = { left: 180, top: 150, width: 100, height: 20 };

export const chatQuoteMarkPopoverStates: readonly ChatQuoteMarkPopoverState[] = [
  { id: "chat-quote-mark-popover-comment", direction: "ltr", comment: "Check this against the release notes", editing: false },
  { id: "chat-quote-mark-popover-empty", direction: "ltr", comment: "", editing: false },
  { id: "chat-quote-mark-popover-long", direction: "ltr", comment: "Перевірити цей фрагмент разом із нотатками до релізу і переконатися, що переклад збігається з англійським текстом", editing: false },
  { id: "chat-quote-mark-popover-editing", direction: "ltr", comment: "Draft note", editing: true },
  { id: "chat-quote-mark-popover-rtl", direction: "rtl", comment: "راجع هذا المقطع", editing: false },
];
