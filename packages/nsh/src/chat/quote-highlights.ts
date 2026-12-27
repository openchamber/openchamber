import { context } from "nsh";

import type { ChatQuoteHighlightApi } from "@/components/chat/hooks/chatQuoteHighlightStore";

export const QuoteHighlights = context<ChatQuoteHighlightApi | null>(null);
