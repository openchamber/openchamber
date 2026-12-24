import { cleanup, host, platform, signal, View } from "nsh";

import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { LaneStatusIcon } from "../../src/ui/lane-status-icon";
import { laneStatusIconStates } from "../../src/ui/lane-status-icon.states";
import { PauseClock } from "../../src/ui/pause-clock";
import { probe } from "../probe";

function Fixture({ language }: { language: "ar" | "en" }) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const previous = locale();
  const ready = signal(previous === language);
  let active = true;
  if (!ready()) void showLocale(language).then((loaded) => { if (active) ready.set(loaded); });
  cleanup(() => { active = false; applyLocale(previous); });

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <PauseClock paused>
        {() => ready() ? laneStatusIconStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
            <LaneStatusIcon
              {...props}
              testID={id}
              className={host.params.colorProbe === "true" ? `${props.className ?? ""} bg-current` : props.className}
            />
          </View>
        )) : null}
      </PauseClock>
    </View>
  );
}

export function LaneStatusIconFixture() {
  return <Fixture language="ar" />;
}

export function LaneStatusIconEnglishFixture() {
  return <Fixture language="en" />;
}
