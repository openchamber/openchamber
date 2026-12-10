import type { ChatQuoteExcerpt } from "@/lib/messages/quoteDisplayText";

export type ChatQuoteBodyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { excerpt: ChatQuoteExcerpt };
};

export const chatQuoteBodyStates: readonly ChatQuoteBodyState[] = [
  { id: "chat-quote-body-plain", width: 320, direction: "ltr", props: { excerpt: { prefix: "", quote: "The quoted sentence on its own", suffix: "", hasContext: false } } },
  { id: "chat-quote-body-context", width: 320, direction: "ltr", props: { excerpt: { prefix: "…text before the ", quote: "quoted part", suffix: " and the text after…", hasContext: true } } },
  { id: "chat-quote-body-prefix", width: 320, direction: "ltr", props: { excerpt: { prefix: "…before the ", quote: "quoted part", suffix: "", hasContext: true } } },
  { id: "chat-quote-body-wrap", width: 160, direction: "ltr", props: { excerpt: { prefix: "…text before the ", quote: "quoted part that wraps over lines", suffix: " and after…", hasContext: true } } },
  { id: "chat-quote-body-rtl", width: 320, direction: "rtl", props: { excerpt: { prefix: "…النص قبل ", quote: "الجزء المقتبس", suffix: " والنص بعد…", hasContext: true } } },
];
