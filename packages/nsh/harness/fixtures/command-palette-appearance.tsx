import { computed, host, signal, Text, View } from "nsh";
import { t as translateLocale } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { Command } from "../../src/ui/command";
import { appearanceCommands } from "../../src/ui/command-palette-appearance";
import { appearanceFrameHeight, appearanceStates } from "../../src/ui/command-palette-appearance.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

type FixtureKey = Parameters<Parameters<typeof appearanceCommands>[0]>[0]
  | "commandPalette.title"
  | "commandPalette.input.placeholder";

function AppearanceFrame(props: { state: typeof appearanceStates[number]; ready: boolean }) {
  const { state } = props;
  const open = signal(!state.closed);
  const reasoningTraces = signal(false);
  const translate = (key: FixtureKey) => state.locale === "en" ? t(key) : translateLocale(key, { locale: state.locale });
  const dismiss = () => {
    if (!open()) return;
    open.set(false);
    probe(`${state.id}:close`)();
  };
  const entries = computed(() => appearanceCommands(translate, (action) => () => {
    dismiss();
    action();
  }, {
    invokeShortcut: (id) => probe(`${state.id}:invokeShortcut:${id}`)(),
    toggleReasoningTraces: () => {
      reasoningTraces.set(!reasoningTraces());
      probe(`${state.id}:showReasoningTraces:${reasoningTraces()}`)();
    },
  }));
  const byId = computed(() => new Map(entries().map((entry) => [entry.id, entry])));
  return (
    <View testID={state.id} style={{ width: state.width, height: appearanceFrameHeight, direction: state.direction }}>
      {open() && props.ready ? (
        <Command
          testID={state.id}
          autoFocus={state.autoFocus}
          items={entries().map(({ id, title, searchText }) => ({ id, label: title, keywords: [searchText] }))}
          shouldFilter={false}
          loop
          accessibilityLabel={translate("commandPalette.title")}
          placeholder={translate("commandPalette.input.placeholder")}
          onCancel={dismiss}
          onSelect={(id) => byId().get(id)?.onSelect()}
          renderItem={({ id, label }) => (
            <>
              <View class="shrink-0 text-muted-foreground">{byId().get(id)?.icon}</View>
              <Text testID={`${state.id}-${id}-label`} class="min-w-0 shrink truncate">{label}</Text>
            </>
          )}
        />
      ) : null}
    </View>
  );
}

export function CommandPaletteAppearanceFixture() {
  const requested = appearanceStates.find(({ id }) => id === host.params.state);
  const states = requested ? [requested] : appearanceStates;
  const arabicReady = signal(false);
  if (states.some(({ locale }) => locale === "ar")) {
    void loadEngineLocale("ar").then(() => arabicReady.set(true));
  }
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <AppearanceFrame state={state} ready={state.locale === "en" || arabicReady()} />)}
    </View>
  );
}
