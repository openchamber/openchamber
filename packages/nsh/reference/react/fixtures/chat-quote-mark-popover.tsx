import { useLayoutEffect, useRef, useState } from "react";

import { ChatQuoteMarkPopover } from "@/components/chat/message/ChatQuoteMarkPopover";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { CHAT_QUOTE_ANCHOR, CHAT_QUOTE_FRAME, chatQuoteMarkPopoverStates } from "../../../src/ui/chat-quote-mark-popover.states";
import type { ChatQuoteMarkPopoverState } from "../../../src/ui/chat-quote-mark-popover.states";
import { PortalsInFixture } from "./portals";

function Quote({ state }: { state: ChatQuoteMarkPopoverState }) {
  const anchor = useRef<HTMLDivElement | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [editing, setEditing] = useState(state.editing);
  const [comment, setComment] = useState(state.comment);
  useLayoutEffect(() => {
    setRect(anchor.current?.getBoundingClientRect() ?? null);
  }, []);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ position: "relative", ...CHAT_QUOTE_FRAME }}>
      <div
        ref={anchor}
        data-testid={`${state.id}-anchor`}
        className="absolute bg-interactive-selection"
        style={{ left: CHAT_QUOTE_ANCHOR.left, top: CHAT_QUOTE_ANCHOR.top, width: CHAT_QUOTE_ANCHOR.width, height: CHAT_QUOTE_ANCHOR.height }}
      />
      {rect ? (
        <ChatQuoteMarkPopover
          ref={(node) => node?.setAttribute("data-testid", state.id)}
          anchorRect={rect}
          comment={comment}
          editing={editing}
          onEditingChange={setEditing}
          onSave={(text) => { setComment(text); return true; }}
          onRemove={() => undefined}
        />
      ) : null}
    </div>
  );
}

function tagParts() {
  for (const { id } of chatQuoteMarkPopoverStates) {
    const root = document.querySelector(`[data-testid="${id}"]`);
    const box = root?.firstElementChild;
    if (!root || !box) continue;
    const textarea = box.querySelector("textarea");
    box.setAttribute("data-testid", textarea ? `${id}-editor` : `${id}-viewer`);
    const buttons = [...box.querySelectorAll("button")];
    if (textarea) {
      textarea.setAttribute("data-testid", `${id}-input`);
      buttons.at(-1)?.setAttribute("data-testid", `${id}-save`);
    } else {
      buttons[0]?.setAttribute("data-testid", `${id}-edit`);
      buttons[1]?.setAttribute("data-testid", `${id}-remove`);
    }
  }
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagParts);
    tagParts();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ChatQuoteMarkPopoverFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {chatQuoteMarkPopoverStates.map((state) => <Quote key={state.id} state={state} />)}
          <PortalsInFixture />
          <Tagging />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
