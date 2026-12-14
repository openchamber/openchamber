import * as React from "react";

import { useChatQuoteHighlightStore } from "@/components/chat/hooks/chatQuoteHighlightStore";
import { ChatQuoteHighlightLayer } from "@/components/chat/message/ChatQuoteHighlightLayer";
import { I18nProvider } from "@/lib/i18n";
import { TooltipProvider } from "@/components/ui/tooltip";

import { chatQuoteHighlightLayerStates, COMMENT, highlightID, MESSAGE_ID, quoteAnchor } from "../../../src/ui/chat-quote-highlight-layer.states";

function HighlightFrame({ state }: { state: typeof chatQuoteHighlightLayerStates[number] }) {
  const id = highlightID(state.id);
  const store = useChatQuoteHighlightStore();
  const [scrollNode, setScrollNode] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!state.marked) return;
    const anchor = quoteAnchor(state.text, state.page ? { kind: "ui", partId: "page" } : undefined);
    const publish = (comment: string) => store.publishMarks(id, [{
      id, anchor, messageId: MESSAGE_ID, comment,
      updateComment: (value) => { publish(value); return true; },
      remove: () => store.publishMarks(id, []),
    }]);
    publish(COMMENT);
    if (state.focused) store.focusMark(id);
    return () => store.publishMarks(id, []);
  }, [id, state, store]);

  const quote = <span data-testid={`${id}-quote`} style={{ fontSize: 14, lineHeight: "20px" }}>{state.pending ? "…" : state.text}</span>;
  return (
    <div ref={setScrollNode} data-testid={id} dir={state.direction} style={{ display: "flex", flexDirection: "column", gap: 8, width: state.width, padding: 16 }}>
      {state.page ? (
        <div data-ui-render-message={MESSAGE_ID} data-ui-render-part="page">{quote}</div>
      ) : (
        <div data-message-id={MESSAGE_ID}><div data-chat-quote-root="">{quote}</div></div>
      )}
      <ChatQuoteHighlightLayer
        store={store}
        scrollNode={scrollNode}
        loadHistoryUntilMessage={async (message) => message === MESSAGE_ID}
        scrollToMessage={async (message) => message === MESSAGE_ID}
      />
    </div>
  );
}

export function ChatQuoteHighlightLayerFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {chatQuoteHighlightLayerStates.map((state) => <HighlightFrame key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
