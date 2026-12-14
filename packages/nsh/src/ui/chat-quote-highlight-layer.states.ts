import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";

export const QUOTE_TEXT = "The project uses an incremental index.";
export const TRANSLATED_QUOTE = "Цей рядок достатньо довгий, щоб переноситися, коли панель чату вузька.";
export const COMMENT = "Check the refresh path.";
export const MESSAGE_ID = "quote-source";

export const quoteAnchor = (text: string, page?: ChatQuoteAnchor["page"]): ChatQuoteAnchor => ({
  text, prefix: "", suffix: "", start: 0, page,
});

type HighlightState = { id: string; width: number; text: string; marked?: boolean; focused?: boolean; pending?: boolean; page?: boolean; direction?: "rtl" };

export const chatQuoteHighlightLayerStates: readonly HighlightState[] = [
  { id: "plain", width: 420, text: QUOTE_TEXT },
  { id: "marked", width: 420, text: QUOTE_TEXT, marked: true },
  { id: "focused", width: 420, text: QUOTE_TEXT, marked: true, focused: true },
  { id: "pending", width: 420, text: QUOTE_TEXT, pending: true },
  { id: "ui-page", width: 420, text: QUOTE_TEXT, marked: true, page: true },
  { id: "narrow-rtl", width: 230, text: TRANSLATED_QUOTE, marked: true, direction: "rtl" },
];

export const highlightID = (state: string) => `chat-quote-highlight-layer-${state}`;
