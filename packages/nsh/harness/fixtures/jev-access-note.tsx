import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { JevAccessNote, SettingsInlineLink } from "../../src/ui/jev-access-note";
import { jevAccessNoteLocale, jevAccessNoteStates, settingsInlineLinkState } from "../../src/ui/jev-access-note.states";
import { probe } from "../probe";

export function JevAccessNoteFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  const activated = signal<string | null>(null);
  void showLocale(jevAccessNoteLocale).then((shown) => ready.set(shown));

  const activate = (id: string) => {
    probe(id)();
    activated.set(id);
  };
  const inline = settingsInlineLinkState;

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() && (
        <>
          <View testID={`${inline.id}-frame`} class="items-start text-[12.5px] leading-[18px] antialiased" style={{ width: inline.width }}>
            <SettingsInlineLink testID={inline.id} onClick={() => activate(inline.id)}>{t(inline.link)}</SettingsInlineLink>
            {activated() === inline.id && <View testID={`${inline.id}-activated`} class="h-px w-full" />}
          </View>
          {jevAccessNoteStates.map(({ id, width, direction, props, sourceNameKey }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <JevAccessNote
                {...props}
                testID={id}
                sourceName={sourceNameKey ? t(sourceNameKey) : undefined}
                openClassificationProviders={() => activate(id)}
              />
              {activated() === id && <View testID={`${id}-activated`} class="h-px w-full" />}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
