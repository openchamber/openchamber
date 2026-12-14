import { signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { Command } from "../../src/ui/command";
import { createCommands } from "../../src/ui/command-palette-create-commands";
import { createCommandsFrameHeight, createCommandsStates } from "../../src/ui/command-palette-create-commands.states";
import type { CreateCommandsState } from "../../src/ui/command-palette-create-commands.states";
import { probe } from "../probe";

type FixtureKey = Parameters<Parameters<typeof createCommands>[0]["t"]>[0]
  | "commandPalette.title" | "commandPalette.input.placeholder" | "commandPalette.empty.noResults";

function Frame({ state }: { state: CreateCommandsState }) {
  const { id, width, direction, locale, isVSCodeRuntime } = state;
  const translate = (key: FixtureKey) => locale === "ar" ? arabic[key] : t(key);
  const selected = signal<string | null>(null);
  const entries = createCommands({
    t: translate,
    isVSCodeRuntime,
    run: (action) => () => {
      const result = action();
      probe(`run:${String(result)}`)();
    },
    startSession: probe("new-session"),
    createWorktreeSession: async () => {
      probe("new-worktree")();
      return "worktree-session";
    },
    openNewWorktreeDialog: () => {
      probe("new-worktree-dialog")();
      return false;
    },
    openOrToggleLeadDraft: probe("new-lead"),
  });
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return (
    <View testID={id} style={{ width, direction, height: createCommandsFrameHeight }}>
      <Command
        testID={id}
        items={entries.map((entry) => ({ id: entry.id, label: entry.searchText }))}
        loop
        listClass="pt-1"
        accessibilityLabel={translate("commandPalette.title")}
        placeholder={translate("commandPalette.input.placeholder")}
        empty={translate("commandPalette.empty.noResults")}
        onSelect={(entryId) => {
          const entry = byId.get(entryId);
          if (!entry) return;
          entry.onSelect();
          probe(`shortcut:${entry.shortcutId}`)();
          selected.set(entryId);
        }}
        renderItem={({ id: entryId }) => {
          const entry = byId.get(entryId);
          return entry ? (
            <>
              <View class="shrink-0 text-muted-foreground">{entry.icon}</View>
              <Text testID={`${id}-${entryId}-label`} class="min-w-0 shrink truncate">{entry.title}</Text>
            </>
          ) : null;
        }}
      />
      {() => {
        const entryId = selected();
        return entryId && (
          <Text testID={`${id}-selected-${entryId}`} class="absolute bottom-0 start-2 text-[12.5px] leading-[18px]">
            {byId.get(entryId)?.title}
          </Text>
        );
      }}
    </View>
  );
}

export function CreateCommandsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {createCommandsStates.map((state) => <Frame state={state} />)}
    </View>
  );
}
