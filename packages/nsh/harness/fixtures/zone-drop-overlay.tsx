import { host, platform, signal, View } from "nsh";

import { direction, showLocale, t } from "../../src/lib/i18n";
import { ZoneDropOverlay } from "../../src/ui/zone-drop-overlay";
import { zoneDropOverlayState, zoneDropProbe } from "../../src/ui/zone-drop-overlay.states";
import { probe } from "../probe";

export function ZoneDropOverlayFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = zoneDropOverlayState(String(host.params.state ?? host.params.unit ?? ""));
  if (state.locale !== "en") void showLocale(state.locale);
  const pointer = signal<{ x: number; y: number } | null>(null);
  const pressed = signal(false);
  const drag = () => {
    if (!state.drag) return undefined;
    return state.labelKey ? { ...state.drag, label: t(state.labelKey) } : state.drag;
  };

  return (
    <View
      testID="fixture"
      class="relative self-start bg-background text-foreground"
      style={{ ...state.frame, direction: direction() }}
    >
      <View testID={`${state.id}-frame`} class="absolute inset-0" />
      {state.passThrough && (
        <View
          testID={`${state.id}-behind`}
          class="absolute focus-visible:bg-primary"
          style={zoneDropProbe.style}
          role="button"
          focusable
          accessibilityLabel={t(zoneDropProbe.labelKey)}
          onMouseMove={(event) => pointer.set(event.pagePosition)}
          onFocus={probe("behind:focus")}
          onPress={() => {
            probe("behind:press")();
            pressed.set(true);
          }}
        />
      )}
      {pressed() && <View testID={`${state.id}-pressed`} class="absolute bg-primary" style={zoneDropProbe.markerStyle} />}
      <ZoneDropOverlay testID={state.id} drag={drag()} hovered={state.hovered} inContextWindow={state.inContextWindow} pointer={pointer()} />
    </View>
  );
}
