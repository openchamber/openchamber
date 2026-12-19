import { effect, host, keymap, platform, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { CommandAutocomplete } from "../../src/ui/command-autocomplete";
import type { CommandAutocompleteHandle, CommandInfo } from "../../src/ui/command-autocomplete";
import { autocompleteCommands, autocompleteGuest, commandAutocompleteFixtureLines } from "../../src/ui/command-autocomplete.states";
import type { CommandAutocompleteState } from "../../src/ui/command-autocomplete.states";
import { probe } from "../probe";

const GUESTS = [autocompleteGuest];
type PickerRef = { current: CommandAutocompleteHandle | null };

function CommandAutocompleteFrame({ state }: { state: CommandAutocompleteState }) {
  const { id, width, height, anchorY, direction, interactive } = state;
  const open = signal(!interactive);
  const value = signal("");
  const focused = signal(false);
  const composing = signal(false);
  const handle: PickerRef = { current: null };
  const sendKey = (key: string) => () => handle.current?.handleKeyDown(key);
  effect(() => {
    if (!interactive || !open() || !focused() || composing()) return;
    return keymap.bind({
      down: sendKey("ArrowDown"),
      up: sendKey("ArrowUp"),
      "ctrl+n": sendKey("ArrowDown"),
      "ctrl+p": sendKey("ArrowUp"),
      enter: sendKey("Enter"),
      tab: sendKey("Tab"),
      escape: sendKey("Escape"),
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });
  const onClose = () => {
    if (!interactive) return;
    probe(`${id}:close`)();
    open.set(false);
  };
  const onSelect = (command: CommandInfo) => {
    probe(`${id}:select:${command.name}`)();
    if (interactive) open.set(false);
  };

  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height, direction }}>
      <View class="absolute inset-x-0" style={{ top: anchorY, height: 0 }}>
        <If when={open()}>
          <CommandAutocomplete
            testID={id}
            currentSessionId={state.sessionId ?? null}
            commandsWithMetadata={state.commands ?? autocompleteCommands}
            refreshCommands={() => probe(`${id}:refresh`)()}
            guestCommands={GUESTS}
            style={state.style}
            searchQuery={interactive ? value().slice(1) : state.query}
            ref={(value) => { handle.current = value; }}
            onClose={onClose}
            onCommandSelect={onSelect}
          />
        </If>
      </View>
      {interactive ? (
        <View class="absolute inset-x-0 bottom-0 flex-row items-center gap-2">
          <Input
            testID={`${id}-input`}
            accessibilityLabel={t("chat.chatInput.placeholder.chatCompact")}
            class="h-8 w-[315px] rounded-lg border border-border px-2 text-[13.5px] leading-[20px] text-foreground"
            value={value()}
            onFocus={() => focused.set(true)}
            onBlur={() => focused.set(false)}
            onCompositionChange={(event) => composing.set(event.composing)}
            onChange={({ value: text }) => {
              value.set(text);
              open.set(text.startsWith("/"));
            }}
          />
          <View
            testID={`${id}-outside`}
            role="button"
            accessibilityLabel={t("gitView.common.close")}
            class="h-8 justify-center px-2"
            onPress={() => probe(`${id}:outside`)()}
          >
            <Text class="text-[13.5px] leading-[20px]">{t("gitView.common.close")}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function CommandAutocompleteFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const lines = commandAutocompleteFixtureLines(String(host.params.state ?? "") || undefined);
  const state = lines[0]?.[0];
  useUIStore.setState({ isMobile: state?.mobile ?? false, sessionGoalEnabled: state?.goalModeEnabled ?? true });
  useSessionUIStore.setState(({ newSessionDraft }) => ({ newSessionDraft: { ...newSessionDraft, open: state?.draft ?? false } }));
  if (state?.translated) void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <If when={!state?.translated || locale() === "ar"}>
        {lines.map((line) => (
          <View class="flex-row gap-3" style={{ direction: "ltr" }}>
            {line.map((entry) => <CommandAutocompleteFrame state={entry} />)}
          </View>
        ))}
      </If>
    </View>
  );
}
