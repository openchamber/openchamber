import { host, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MessageSearchSettings } from "../../src/ui/message-search-settings";
import { messageSearchFixtureServer, messageSearchSettingsState } from "../../src/ui/message-search-settings.states";
import { probe } from "../probe";

export function MessageSearchSettingsFixture() {
  const entry = messageSearchSettingsState(String(host.params.state ?? host.params.unit ?? ""));
  const server = messageSearchFixtureServer(entry);
  const enabled = signal(entry.props.messageSearchEnabled);
  if (locale() !== entry.locale) void showLocale(entry.locale);

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground antialiased">
      {locale() === entry.locale && (
        <View testID={`${entry.id}-frame`} style={{ width: entry.width, direction: entry.direction }}>
          <MessageSearchSettings
            testID={entry.id}
            messageSearchEnabled={enabled()}
            setMessageSearchEnabled={(next) => {
              probe(`enabled:${next}`)();
              server.toggle(next);
              enabled.set(next);
            }}
            readMessageSearchStatus={() => {
              probe("read")();
              return server.read();
            }}
            deleteMessageSearchIndex={() => {
              probe(enabled() ? "rebuild" : "delete")();
              return server.remove(enabled());
            }}
            working={entry.props.working}
          />
        </View>
      )}
    </View>
  );
}
