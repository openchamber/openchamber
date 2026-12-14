import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Command } from "../../src/ui/command";
import { messageHitCommandItem } from "../../src/ui/command-palette-messages";
import {
  commandPaletteMessagesStates,
  messageChosenId,
  messageFixtureLocale,
  messageStateId,
} from "../../src/ui/command-palette-messages.states";
import { probe } from "../probe";

function MessageFrame({ frame }: { frame: (typeof commandPaletteMessagesStates)[number] }) {
  const chosen = signal<string | null>(null);
  const entries = frame.rows.map((state) => {
    const testID = messageStateId(frame, state);
    return messageHitCommandItem({
      ...state,
      testID,
      onSelect: (hit) => {
        probe(`${testID}:select:${JSON.stringify(hit)}`)();
        chosen.set(messageChosenId(testID));
      },
    });
  });
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const cancel = () => {
    probe(`${frame.id}:cancel`)();
    chosen.set(`${frame.id}-cancelled`);
  };

  return (
    <View testID={`${frame.id}-frame`} style={{ width: frame.width, height: frame.height, direction: frame.direction }}>
      {chosen() ? <View testID={chosen() ?? undefined} class="size-1" /> : (
        <Command
          testID={frame.id}
          items={entries.map(({ item }) => ({ id: item.id, label: item.label }))}
          renderItem={(item) => byId.get(item.id)?.render()}
          onSelect={(id) => byId.get(id)?.select()}
          onCancel={cancel}
          placeholder={t("commandPalette.messages.placeholder")}
          accessibilityLabel={t("commandPalette.messages.placeholder")}
          shouldFilter={false}
          loop
          listClass="pt-1"
        />
      )}
    </View>
  );
}

export function MessageHitItemFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(messageFixtureLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === messageFixtureLocale
        ? commandPaletteMessagesStates.map((frame) => <MessageFrame frame={frame} />)
        : null}
    </View>
  );
}
