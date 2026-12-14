import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { GuestRowMarkIcon, GuestRowMarkLines, GuestRowMarks } from "../../src/ui/guest-row-marks";
import { guestRowMarksLocale, guestRowMarksStates } from "../../src/ui/guest-row-marks.states";
import { probe } from "../probe";

export function GuestRowMarksFixture() {
  const opened = signal<string | null>(null);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(guestRowMarksLocale);

  return () => locale() === guestRowMarksLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background ps-36 pe-4 pt-14 pb-4 text-foreground text-[16px] leading-[24px] antialiased">
      {guestRowMarksStates.map((state) => (
        <View testID={state.id} class="relative min-h-3" style={{ width: state.width, direction: state.direction }}>
          {state.kind === "icon" ? (
            <GuestRowMarkIcon mark={state.mark} className={state.className} testID={`${state.id}-icon`} />
          ) : state.kind === "lines" ? (
            <GuestRowMarkLines marks={state.marks} testID={state.id} />
          ) : (
            <View
              class="flex-row items-center gap-1"
              focusable={false}
              onPress={state.marks.length > 0 ? probe(`${state.id}-parent`) : undefined}
            >
              <GuestRowMarks
                marks={state.marks}
                testID={state.id}
                onOpen={(mark) => {
                  probe(`open:${JSON.stringify(mark)}`)();
                  opened.set(`${state.id}-opened-${mark.guestId}`);
                }}
              />
            </View>
          )}
          {opened()?.startsWith(`${state.id}-opened-`) ? (
            <View testID={opened() ?? undefined} class="absolute end-0 top-0 size-1" />
          ) : null}
        </View>
      ))}
    </View>
  ) : null;
}
