import { keymap, signal, View } from "nsh";

import { AppStartupOverlay, ConfigUpdateOverlay } from "../../src/ui/startup-overlays";
import { OVERLAY_FRAME } from "../../src/ui/startup-overlays.states";

export function StartupOverlaysFixture() {
  const ready = signal(false);
  const updating = signal(false);
  keymap.bind({ "mod+r": () => ready.set(!ready()), "mod+u": () => updating.set(!updating()) }, { when: "always" });
  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased" style={OVERLAY_FRAME}>
      <AppStartupOverlay testID="startup" ready={ready()} />
      <ConfigUpdateOverlay testID="config" updating={updating()} />
    </View>
  );
}
