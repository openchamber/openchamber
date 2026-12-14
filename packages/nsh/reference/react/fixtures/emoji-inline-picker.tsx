import * as React from "react";

import { emojiInlinePicker } from "@/components/emoji/emojiInlinePicker";
import { I18nProvider } from "@/lib/i18n";

import { emojiInlinePickerStates } from "../../../src/ui/emoji-inline-picker.states";
import type { EmojiInlinePickerState } from "../../../src/ui/emoji-inline-picker.states";

function StateFrame({ state }: { state: EmojiInlinePickerState }) {
  const match = emojiInlinePicker.match(state.value, state.caret);
  const [open, setOpen] = React.useState(match !== null);
  const [written, setWritten] = React.useState("");
  const ref = React.useRef(null);
  const close = React.useCallback(() => setOpen(false), []);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: 300, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div className="relative flex h-8 items-center gap-2 rounded-md border border-border px-2">
        <span data-testid={`${state.id}-match`} style={{ fontSize: 13.5, lineHeight: "20px" }}>
          {`${state.value} ${match ? `${match.from}:${match.query}` : "none"}${written}`}
        </span>
        {open && match ? emojiInlinePicker.render({
          ref,
          query: match.query,
          style: state.maxHeight === undefined ? {} : { maxHeight: state.maxHeight },
          close,
          write: (text) => {
            setWritten(` ${JSON.stringify(text)}`);
            setOpen(false);
          },
        }) : null}
      </div>
    </div>
  );
}

export function EmojiInlinePickerFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {emojiInlinePickerStates.map((state) => <StateFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
