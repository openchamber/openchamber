import { cleanup, host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { BrowserFrame, type BrowserFrameContentProps } from "../../src/ui/browser-frame";
import {
  BROWSER_FRAME_HEIGHT, BROWSER_FRAME_LATE_LOAD_MS, BROWSER_FRAME_WAIT_MS,
  browserFrameStates, type BrowserFrameState,
} from "../../src/ui/browser-frame.states";
import { clockStep } from "../../src/ui/clock";
import { PauseClock } from "../../src/ui/pause-clock";
import { probe } from "../probe";

function ClockProbe() {
  const step = clockStep(() => false, "second");
  probe(`browser-frame-clock-phase-${step()}`)();
  return null;
}

function FrameCase({ state, animate }: { state: BrowserFrameState; animate: boolean }) {
  const { id, width, direction, props, loaded } = state;
  const live = animate && id === "browser-frame-loading";
  const lateLoad = animate && (live || id === "browser-frame-waiting");

  function renderFrame({ src, onLoad }: BrowserFrameContentProps) {
    if (animate) probe(`${id}:src:${src}`)();
    if (loaded || lateLoad) {
      const timer = setTimeout(onLoad, loaded ? 0 : BROWSER_FRAME_LATE_LOAD_MS);
      cleanup(() => clearTimeout(timer));
    }
    return null;
  }

  return (
    <View testID={`${id}-frame`} style={{ width, height: BROWSER_FRAME_HEIGHT, direction }}>
      <PauseClock paused={!live}>
        <BrowserFrame {...props} title={props.title ?? t("contextPanel.browser.frameTitle")} testID={id} renderFrame={renderFrame} />
      </PauseClock>
    </View>
  );
}

export function BrowserFrameFixture() {
  void showLocale("ar");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const animate = host.params.animate === "true";
  const sampleClock = signal(false);
  if (animate) {
    const timer = setTimeout(() => sampleClock.set(true), BROWSER_FRAME_WAIT_MS + 500);
    cleanup(() => clearTimeout(timer));
  }

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={{ direction: "ltr" }}>
      {browserFrameStates.map((state) => <FrameCase state={state} animate={animate} />)}
      {sampleClock() ? <ClockProbe /> : null}
    </View>
  );
}
