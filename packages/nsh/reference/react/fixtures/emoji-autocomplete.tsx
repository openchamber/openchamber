import * as React from "react";

import { EmojiAutocomplete } from "@/components/emoji/EmojiAutocomplete";
import type { EmojiAutocompleteHandle } from "@/components/emoji/EmojiAutocomplete";
import { I18nProvider } from "@/lib/i18n";

import { EMOJI_KEYS, emojiAutocompleteStates } from "../../../src/ui/emoji-autocomplete.states";
import type { EmojiAutocompleteState } from "../../../src/ui/emoji-autocomplete.states";
import { Tagger } from "./tag";

const tag = (fixture: HTMLElement) => {
  for (const state of emojiAutocompleteStates) {
    const popup = fixture.querySelector(`[data-testid="${state.id}-frame"] .oc-glass-popover`);
    if (!popup) continue;
    popup.setAttribute("data-testid", state.id);
    popup.querySelectorAll(".cursor-pointer").forEach((row, index) => row.setAttribute("data-testid", `${state.id}-row-${index}`));
  }
};

function StateFrame({ state }: { state: EmojiAutocompleteState }) {
  const [open, setOpen] = React.useState(true);
  const [picked, setPicked] = React.useState("");
  const handle = React.useRef<EmojiAutocompleteHandle>(null);
  const close = React.useCallback(() => setOpen(false), []);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: 300, display: "flex", flexDirection: "column", justifyContent: "flex-end", position: "relative" }}>
      <div className="relative flex h-8 items-center gap-2 rounded-md border border-border px-2">
        <span data-testid={`${state.id}-picked`} style={{ fontSize: 13.5, lineHeight: "20px" }}>{`:${state.searchQuery} ${picked}`}</span>
        {open ? (
          <EmojiAutocomplete
            ref={handle}
            searchQuery={state.searchQuery}
            style={state.maxHeight === undefined ? undefined : { maxHeight: state.maxHeight }}
            onEmojiSelect={(emoji) => {
              setPicked(emoji);
              setOpen(false);
            }}
            onClose={close}
          />
        ) : null}
      </div>
      {state.keys ? (
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          {EMOJI_KEYS.map((key) => (
            <button key={key} type="button" data-testid={`${state.id}-key-${key}`} onClick={() => handle.current?.handleKeyDown(key)} style={{ all: "unset", fontSize: 12, lineHeight: "16px" }}>
              {key}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function EmojiAutocompleteFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {emojiAutocompleteStates.map((state) => <StateFrame key={state.id} state={state} />)}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
