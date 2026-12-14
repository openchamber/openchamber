import * as React from "react";

import { SnippetAutocomplete } from "@/components/chat/SnippetAutocomplete";
import type { SnippetAutocompleteHandle } from "@/components/chat/SnippetAutocomplete";
import { I18nProvider } from "@/lib/i18n";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { SNIPPET_KEYS, SNIPPETS, snippetAutocompleteStatesOf } from "../../../src/ui/snippet-autocomplete.states";
import type { SnippetAutocompleteFixtureKind, SnippetAutocompleteState } from "../../../src/ui/snippet-autocomplete.states";
import { Tagger } from "./tag";

const tag = (states: readonly SnippetAutocompleteState[]) => (fixture: HTMLElement) => {
  for (const state of states) {
    const popup = fixture.querySelector(`[data-testid="${state.id}-frame"] .oc-glass-popover`);
    if (!popup) continue;
    popup.setAttribute("data-testid", state.id);
    const rows = [...popup.querySelectorAll(".cursor-pointer")];
    let snippetIndex = 0;
    for (const row of rows) {
      const label = row.textContent?.trim() ?? "";
      if (label.startsWith("#")) row.setAttribute("data-testid", `${state.id}-snippet-${snippetIndex++}`);
      else if (label.startsWith("Save draft")) row.setAttribute("data-testid", `${state.id}-action-save-draft`);
      else if (label.startsWith("Create")) row.setAttribute("data-testid", `${state.id}-action-create`);
      else row.setAttribute("data-testid", `${state.id}-action-new`);
    }
    popup.querySelector(":scope > .border-t")?.setAttribute("data-testid", `${state.id}-footer`);
  }
};

function StateFrame({ state }: { state: SnippetAutocompleteState }) {
  const [open, setOpen] = React.useState(true);
  const [outcome, setOutcome] = React.useState("");
  const handle = React.useRef<SnippetAutocompleteHandle>(null);
  const close = React.useCallback(() => setOpen(false), []);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: 320, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div className="relative flex h-8 items-center gap-2 rounded-md border border-border px-2">
        <span data-testid={`${state.id}-outcome`} style={{ fontSize: 13.5, lineHeight: "20px" }}>{`#${state.searchQuery}${outcome}`}</span>
        {open ? (
          <SnippetAutocomplete
            ref={handle}
            searchQuery={state.searchQuery}
            draftText={state.draftText}
            style={state.maxHeight === undefined ? undefined : { maxHeight: state.maxHeight }}
            onSnippetSelect={(_snippet, trigger) => {
              setOutcome(` → ${trigger}`);
              setOpen(false);
            }}
            onClose={close}
          />
        ) : null}
      </div>
      {state.keys ? (
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          {SNIPPET_KEYS.map((key) => (
            <button key={key} type="button" data-testid={`${state.id}-key-${key}`} onClick={() => handle.current?.handleKeyDown(key)} style={{ all: "unset", fontSize: 12, lineHeight: "16px" }}>
              {key}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Fixture({ kind }: { kind: SnippetAutocompleteFixtureKind }) {
  React.useState(() => {
    useUIStore.setState({ isMobile: kind === "mobile" });
    useSnippetsStore.setState({ snippets: [...SNIPPETS], loadSnippets: async () => true, quickCreate: null });
  });
  const states = snippetAutocompleteStatesOf[kind];
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map((state) => <StateFrame key={state.id} state={state} />)}
      </div>
      <Tagger apply={tag(states)} />
    </I18nProvider>
  );
}

export const SnippetAutocompleteFixture = () => <Fixture kind="desktop" />;
export const SnippetAutocompleteMobileFixture = () => <Fixture kind="mobile" />;
