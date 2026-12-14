import { useEffect, useState } from "react";

import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { appearanceCommands } from "@/components/ui/commandPaletteAppearance";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import type { I18nKey } from "@/lib/i18n";
import { shortcutRegistry } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { appearanceFrameHeight, appearanceStates } from "../../../src/ui/command-palette-appearance.states";

function AppearanceFrame({ state }: { state: typeof appearanceStates[number] }) {
  const [open, setOpen] = useState(!state.closed);
  const translate = (key: I18nKey) => (state.locale === "ar" ? arabic : english)[key];
  const entries = appearanceCommands(translate, (action) => () => {
    setOpen(false);
    action();
  });
  const title = translate("commandPalette.title");
  return (
    <div
      data-testid={state.id}
      dir={state.direction}
      lang={state.locale}
      style={{ width: state.width, height: appearanceFrameHeight, display: "flex" }}
    >
      {open && (
        <Command
          label={title}
          loop
          shouldFilter={false}
          data-testid={`${state.id}-root`}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) setOpen(false);
          }}
        >
          <CommandInput autoFocus={state.autoFocus} placeholder={translate("commandPalette.input.placeholder")} />
          <CommandList label={title} className="px-1">
            {entries.map((entry) => (
              <CommandItem
                key={entry.id}
                data-testid={`${state.id}-${entry.id}`}
                value={entry.id}
                onSelect={entry.onSelect}
              >
                {entry.icon}
                <span data-testid={`${state.id}-${entry.id}-label`} className="truncate">{entry.title}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      )}
    </div>
  );
}

export function CommandPaletteAppearanceFixture() {
  useEffect(() => {
    const initial = useUIStore.getState().showReasoningTraces;
    useUIStore.getState().setShowReasoningTraces(false);
    const unregister = shortcutRegistry.register("cycle_theme", () => undefined);
    return () => {
      unregister();
      useUIStore.getState().setShowReasoningTraces(initial);
    };
  }, []);
  const requestedId = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  const requested = appearanceStates.find(({ id }) => id === requestedId);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {(requested ? [requested] : appearanceStates).map((state) => <AppearanceFrame key={state.id} state={state} />)}
    </div>
  );
}
