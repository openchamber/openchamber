import { cleanup, effect, host, keymap, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { AppStartupOverlay } from "../../src/ui/app-startup-overlay";
import {
  appStartupOverlayStates, STARTUP_FRAME_HEIGHT, STARTUP_HINT_DELAY, startupTimeline,
} from "../../src/ui/app-startup-overlay.states";
import { probe } from "../probe";

function StartupMatrix(props: { state?: string }) {
  const states = appStartupOverlayStates.filter(({ id }) => !props.state || props.state === id);
  const hasSlowState = states.some(({ slow }) => slow);
  const settled = signal(!hasSlowState);
  if (hasSlowState) {
    const timer = setTimeout(() => settled.set(true), STARTUP_HINT_DELAY + 1);
    cleanup(() => clearTimeout(timer));
  }

  return (
    <>
      {states.map(({ id, width, direction, slow, props: overlayProps }) => (
        <View
          class="relative shrink-0 overflow-hidden"
          testID={settled() ? `${id}-frame` : undefined}
          style={{ width, height: STARTUP_FRAME_HEIGHT, direction }}
        >
          <If when={slow || overlayProps.ready || settled()}>
            <AppStartupOverlay testID={settled() ? id : undefined} {...overlayProps} />
          </If>
        </View>
      ))}
    </>
  );
}

function StartupTimelineFixture() {
  const ready = signal(false);
  const pressed = signal(false);
  const captureReady = signal(false);
  const record = probe(startupTimeline.underlay);
  keymap.bind({ [startupTimeline.toggleReady]: () => ready.set(!ready()) }, { when: "always" });
  effect(() => {
    if (!pressed()) return;
    const timer = setTimeout(() => captureReady.set(true), startupTimeline.captureAfterFade);
    return () => clearTimeout(timer);
  });

  return (
    <View class="relative items-center justify-center" style={{ width: 252, height: STARTUP_FRAME_HEIGHT }}>
      <View
        role="button"
        accessibilityLabel={t("gitView.operation.continue")}
        testID={startupTimeline.underlay}
        class="h-8 w-24"
        onPress={() => {
          record();
          pressed.set(true);
        }}
      />
      <If when={captureReady()}>
        <View testID={startupTimeline.pressed} class="absolute bottom-0 size-1" />
      </If>
      <AppStartupOverlay ready={ready()} testID={startupTimeline.state} />
    </View>
  );
}

export function AppStartupOverlayFixture() {
  const state = appStartupOverlayStates.find(({ id }) => id === host.params.state)?.id;
  const timeline = state === startupTimeline.state;
  const localized = signal(timeline);
  if (!timeline) void showLocale("ar").then(localized.set);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      <If when={localized()}>
        {timeline ? <StartupTimelineFixture /> : <StartupMatrix state={state} />}
      </If>
    </View>
  );
}
