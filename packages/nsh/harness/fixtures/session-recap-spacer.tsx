import { host, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import dictionary from "../../src/lib/i18n/catalogs/fr.json";
import { Button } from "../../src/ui/button";
import { SessionRecapNote } from "../../src/ui/session-recap-spacer";
import { sessionRecapFixtureLocale, sessionRecapSpacerStates } from "../../src/ui/session-recap-spacer.states";
import { probe } from "../probe";

export function SessionRecapNoteFixture() {
  const enabled = signal(true);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({
    [sessionRecapFixtureLocale]: {
      "chat.recap.aria": dictionary["chat.recap.aria"],
      "chat.recap.label": dictionary["chat.recap.label"],
    },
  });
  setLocale(sessionRecapFixtureLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="recap-enabled" label="Show recap" variant="ghost" size="sm" pressed={enabled()} onPress={() => enabled.set(!enabled())} />
      {sessionRecapSpacerStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionRecapNote testID={id} {...props} visibleRecap={enabled() ? props.visibleRecap : null} />
        </View>
      ))}
    </View>
  );
}
