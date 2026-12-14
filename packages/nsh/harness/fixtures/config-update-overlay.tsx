import { cleanup, host, keymap, platform, signal, View } from "nsh";

import { finishConfigUpdate, startConfigUpdate } from "@/lib/configUpdate";

import { showLocale } from "../../src/lib/i18n";
import { ConfigUpdateOverlay } from "../../src/ui/config-update-overlay";
import { configUpdateOverlayStates, longUpdateMessage } from "../../src/ui/config-update-overlay.states";
import { probe } from "../probe";

export function ConfigUpdateOverlayFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("ar");

  const pending = signal(0);
  const start = () => {
    startConfigUpdate(longUpdateMessage);
    pending.set(pending() + 1);
  };
  const finish = () => {
    if (pending() === 0) return;
    finishConfigUpdate();
    pending.set(pending() - 1);
  };
  if (host.params.state !== "config-update-overlay-idle") start();
  cleanup(() => {
    for (let remaining = pending(); remaining > 0; remaining--) finishConfigUpdate();
  });
  cleanup(keymap.bind({ f8: finish, f9: start }, { when: "always" }));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4">
      {configUpdateOverlayStates.map(({ id, width, height, direction, isUpdating }) => (
        <View testID={`${id}-frame`} class="relative shrink-0" style={{ width, height, direction }}>
          {isUpdating || pending() === 0 ? <ConfigUpdateOverlay testID={id} /> : null}
        </View>
      ))}
    </View>
  );
}
