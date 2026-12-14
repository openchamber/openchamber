import { OpenCode } from "@opencode/client";
import { useRef, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { CommandAutocomplete } from "@/components/chat/CommandAutocomplete";
import type { CommandAutocompleteHandle } from "@/components/chat/CommandAutocomplete";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useCommandsStore } from "@/stores/useCommandsStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { autocompleteCommands, autocompleteGuest, commandAutocompleteFixtureLines, commandAutocompleteStates } from "../../../src/ui/command-autocomplete.states";
import type { CommandAutocompleteState } from "../../../src/ui/command-autocomplete.states";
import { Tagger } from "./tag";

const DIRECTORY = "/command-autocomplete-fixture";
const SDK = OpenCode.make({
  baseUrl: "http://command-autocomplete.test",
  fetch: () => new Promise<Response>(() => undefined),
});

function tagFixture(root: HTMLElement) {
  for (const { id } of commandAutocompleteStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const popup = frame?.querySelector(".oc-glass-popover");
    popup?.setAttribute("data-testid", id);
    popup?.querySelectorAll(".cursor-pointer").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-row-${index}`);
    });
    popup?.querySelector(".overlay-scrollbar-container .typography-ui-label.text-muted-foreground")
      ?.setAttribute("data-testid", `${id}-empty`);
    popup?.querySelector(".border-t.typography-meta")?.setAttribute("data-testid", `${id}-hint`);
  }
}

function CommandAutocompleteFrame({ state }: { state: CommandAutocompleteState }) {
  const { t } = useI18n();
  const { id, width, height, anchorY, interactive } = state;
  const [open, setOpen] = useState(!interactive);
  const [value, setValue] = useState("");
  const handle = useRef<CommandAutocompleteHandle>(null);

  return (
    <div data-testid={`${id}-frame`} dir={state.direction} className="relative shrink-0" style={{ width, height }}>
      <div className="absolute inset-x-0" style={{ top: anchorY, height: 0 }}>
        {open ? (
          <ChatColumnSessionContext.Provider value={{ sessionId: state.sessionId ?? null, directory: DIRECTORY }}>
            <CommandAutocomplete
              ref={handle}
              searchQuery={interactive ? value.slice(1) : state.query}
              style={state.style}
              onClose={() => { if (interactive) setOpen(false); }}
              onCommandSelect={() => { if (interactive) setOpen(false); }}
            />
          </ChatColumnSessionContext.Provider>
        ) : null}
      </div>
      {interactive ? (
        <div className="absolute inset-x-0 bottom-0 flex flex-row items-center gap-2">
          <input
            data-testid={`${id}-input`}
            aria-label={t("chat.chatInput.placeholder.chatCompact")}
            className="h-8 w-[315px] rounded-lg border border-border px-2 typography-ui-label text-foreground"
            value={value}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setValue(next);
              setOpen(next.startsWith("/"));
            }}
            onKeyDown={(event) => {
              if (!open || event.nativeEvent.isComposing) return;
              const key = event.ctrlKey && event.key === "n" ? "ArrowDown" : event.ctrlKey && event.key === "p" ? "ArrowUp" : event.key;
              if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(key)) return;
              event.preventDefault();
              handle.current?.handleKeyDown(key);
            }}
          />
          <button type="button" className="h-8 px-2 typography-ui-label" data-testid={`${id}-outside`}>
            {t("gitView.common.close")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function CommandAutocompleteFixture() {
  const [lines] = useState(() => {
    const requested = new URLSearchParams(location.search).get("state") ?? undefined;
    const selected = commandAutocompleteFixtureLines(requested);
    const state = selected[0]?.[0];
    useDirectoryStore.setState({ currentDirectory: DIRECTORY });
    useUIStore.setState({ isMobile: state?.mobile ?? false, sessionGoalEnabled: state?.goalModeEnabled ?? true });
    useSessionUIStore.setState(({ newSessionDraft }) => ({ newSessionDraft: { ...newSessionDraft, open: state?.draft ?? false } }));
    useCommandsStore.setState({
      commandsByDirectory: { [DIRECTORY]: [...(state?.commands ?? autocompleteCommands)] },
      loadCommands: async () => true,
    });
    useGuestsStore.setState({
      guests: [{
        id: autocompleteGuest.guestId,
        name: autocompleteGuest.guestName,
        icon: "terminal",
        backgroundEntry: "fixture.js",
        capabilities: { requested: [], granted: [] },
        commands: [autocompleteGuest.command],
      }],
    });
    if (state?.translated) void useI18nStore.getState().setLocale("ar");
    return selected;
  });
  const currentLocale = useI18nStore((state) => state.locale);
  const ready = !lines[0]?.[0]?.translated || currentLocale === "ar";

  return (
    <SyncProvider sdk={SDK} directory="">
      <I18nProvider>
        <div className="flex w-fit flex-col items-start gap-3 bg-background p-4 text-foreground">
          <Tagger apply={tagFixture} />
          {ready && lines.map((line) => (
            <div className="flex gap-3" dir="ltr" key={line[0].line}>
              {line.map((state) => <CommandAutocompleteFrame state={state} key={state.id} />)}
            </div>
          ))}
        </div>
      </I18nProvider>
    </SyncProvider>
  );
}
