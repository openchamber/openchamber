import { effect, Overlay, signal, View } from "nsh";

import { getConfigUpdateSnapshot, subscribeConfigUpdate } from "@/lib/configUpdate";

import { t } from "../lib/i18n";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";

export function ConfigUpdateOverlay(props: { testID?: string } = {}) {
  const updating = signal(getConfigUpdateSnapshot().isUpdating);
  effect(() => subscribeConfigUpdate(({ isUpdating }) => updating.set(isUpdating)));

  return () => updating() ? (
    <View testID={props.testID} class="absolute inset-0 z-[9999] items-center justify-center bg-background/90">
      <OpenChamberLogo width={80} height={80} isAnimated label={t("openChamberLogo.aria.logo")} />
    </View>
  ) : null;
}

export function ConfigUpdateScreen(props: { updating?: boolean; testID?: string }) {
  const updating = signal(getConfigUpdateSnapshot().isUpdating);
  effect(() => subscribeConfigUpdate(({ isUpdating }) => updating.set(isUpdating)));
  return () => updating() || props.updating ? (
    <Overlay layer="top" style={{ left: 0, right: 0, top: 0, bottom: 0 }}>
      <View testID={props.testID} class="h-full w-full items-center justify-center bg-background/90">
        <OpenChamberLogo testID={props.testID ? `${props.testID}-logo` : undefined} width={80} height={80} isAnimated label={t("openChamberLogo.aria.logo")} />
      </View>
    </Overlay>
  ) : null;
}
