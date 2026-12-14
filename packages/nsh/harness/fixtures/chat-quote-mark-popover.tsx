import { signal, View } from "nsh";
import type { ViewRef } from "nsh";

import { ChatQuoteMarkPopover } from "../../src/ui/chat-quote-mark-popover";
import { CHAT_QUOTE_ANCHOR, CHAT_QUOTE_FRAME, chatQuoteMarkPopoverStates } from "../../src/ui/chat-quote-mark-popover.states";
import type { ChatQuoteMarkPopoverState } from "../../src/ui/chat-quote-mark-popover.states";
import { probe } from "../probe";

function Quote(props: { state: ChatQuoteMarkPopoverState }) {
  const { id, direction } = props.state;
  const anchor = signal<ViewRef | null>(null);
  const editing = signal(props.state.editing);
  const comment = signal(props.state.comment);
  return (
    <View testID={`${id}-frame`} class="relative" style={{ ...CHAT_QUOTE_FRAME, direction }}>
      <View
        ref={(node) => anchor.set(node)}
        testID={`${id}-anchor`}
        class="absolute bg-interactive-selection"
        style={{ left: CHAT_QUOTE_ANCHOR.left, top: CHAT_QUOTE_ANCHOR.top, width: CHAT_QUOTE_ANCHOR.width, height: CHAT_QUOTE_ANCHOR.height }}
      />
      {anchor() ? (
        <ChatQuoteMarkPopover
          testID={id}
          anchor={anchor()}
          anchorRect={{ ...CHAT_QUOTE_ANCHOR, bottom: CHAT_QUOTE_ANCHOR.top + CHAT_QUOTE_ANCHOR.height }}
          comment={comment()}
          editing={editing()}
          onEditingChange={(next) => {
            probe(`${id}:editing:${next}`)();
            editing.set(next);
          }}
          onSave={(text) => {
            probe(`${id}:save:${text}`)();
            comment.set(text);
            return true;
          }}
          onRemove={probe(`${id}:remove`)}
        />
      ) : null}
    </View>
  );
}

export function ChatQuoteMarkPopoverFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {chatQuoteMarkPopoverStates.map((state) => <Quote state={state} />)}
    </View>
  );
}
