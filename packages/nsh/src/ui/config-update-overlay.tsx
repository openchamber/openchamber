import { effect, signal, View } from "nsh";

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
