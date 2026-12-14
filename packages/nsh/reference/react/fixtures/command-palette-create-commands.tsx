import { useMemo, useState } from "react";

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { createCommands } from "@/components/ui/commandPaletteCreateCommands";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import type { VSCodeBootstrapConfig } from "@/lib/vscodeBootstrap";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createCommandsFrameHeight, createCommandsStates } from "../../../src/ui/command-palette-create-commands.states";
import type { CreateCommandsState } from "../../../src/ui/command-palette-create-commands.states";

function readCommands(state: CreateCommandsState) {
  const dictionary = state.locale === "ar" ? arabic : english;
  const runtimeWindow: Window & { __VSCODE_CONFIG__?: VSCodeBootstrapConfig } = window;
  const original = runtimeWindow.__VSCODE_CONFIG__;
  if (state.isVSCodeRuntime) runtimeWindow.__VSCODE_CONFIG__ = {};
  try {
    return createCommands({
      t: (key) => dictionary[key],
      startSession: () => {},
      run: (action) => () => {
        const { newSessionDraft, currentSessionId } = useSessionUIStore.getState();
        const { isNewWorktreeDialogOpen } = useUIStore.getState();
        useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...newSessionDraft, open: true, target: "chat" } });
        try {
          void action();
        } finally {
          useSessionUIStore.setState({ newSessionDraft, currentSessionId });
          useUIStore.setState({ isNewWorktreeDialogOpen });
        }
      },
    });
  } finally {
    if (state.isVSCodeRuntime) {
      if (original === undefined) delete runtimeWindow.__VSCODE_CONFIG__;
      else runtimeWindow.__VSCODE_CONFIG__ = original;
    }
  }
}

function Frame({ state }: { state: CreateCommandsState }) {
  const { id, width, direction, locale } = state;
  const dictionary = locale === "ar" ? arabic : english;
  const entries = useMemo(() => readCommands(state), [state]);
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div data-testid={id} dir={direction} style={{ width, height: createCommandsFrameHeight, position: "relative" }}>
      <Command data-testid={`${id}-root`} label={dictionary["commandPalette.title"]} loop>
        <CommandInput aria-label={dictionary["commandPalette.title"]} placeholder={dictionary["commandPalette.input.placeholder"]} />
        <CommandList>
          <CommandEmpty data-testid={`${id}-empty`}>{dictionary["commandPalette.empty.noResults"]}</CommandEmpty>
          <CommandGroup>
            {entries.map((entry) => (
              <CommandItem
                key={entry.id}
                value={entry.searchText}
                data-testid={`${id}-${entry.id}`}
                onSelect={() => {
                  entry.onSelect();
                  setSelected(entry.id);
                }}
              >
                {entry.icon}
                <span data-testid={`${id}-${entry.id}-label`} className="truncate">{entry.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
      {selected && (
        <div data-testid={`${id}-selected-${selected}`} className="absolute bottom-0 start-2 typography-meta">
          {entries.find((entry) => entry.id === selected)?.title}
        </div>
      )}
    </div>
  );
}

export function CreateCommandsFixture() {
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      {createCommandsStates.map((state) => <Frame key={state.id} state={state} />)}
    </div>
  );
}
