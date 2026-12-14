import { cleanup, createMotion, effect, Image, lifecycle, platform, safeAreaInsets, Text, untracked, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { icons } from "./icons";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";

export type MobileQrScannerOverlayProps = {
  onCancel: () => void;
  qrScanDrawsOwnScreen?: boolean;
  testID?: string;
};

export type MobileQrConnectionLoadingProps = {
  testID?: string;
};

const overlayClass = "absolute inset-0 z-[1000]";

export function MobileQrScannerOverlay(props: MobileQrScannerOverlayProps) {
  const insets = safeAreaInsets();
  let wasBackground = untracked(lifecycle) === "background";
  effect(() => {
    const background = lifecycle() === "background";
    const enteredBackground = background && !wasBackground;
    wasBackground = background;
    if (enteredBackground) untracked(() => props.onCancel());
  });

  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => (props.qrScanDrawsOwnScreen ?? (platform.os === "android")) ? (
    <View
      testID={props.testID}
      role="dialog"
      accessibilityLabel={t("mobile.connect.scanQr")}
      class={`${overlayClass} flex-col overflow-hidden px-6 text-foreground`}
      style={{ paddingTop: insets().top + 24, paddingBottom: insets().bottom + 24 }}
    >
      <View class="flex-1 flex-col items-center justify-center gap-6">
        <View
          testID={partID("guide")}
          class="w-full max-w-72 rounded-[28px] border-2 border-foreground/90 shadow-[0_0_0_9999px_var(--qr-scanner-scrim)]"
          style={{ aspectRatio: 1 }}
          accessibilityElementsHidden
        />
        <View
          testID={partID("hint")}
          class="max-w-[384px] rounded-[16px] border border-oc-edge bg-background px-4 py-3 shadow-sm"
        >
          <Text class="text-center text-[14px] leading-[21px] text-foreground">
            {t("mobile.connect.welcome.scanHint", {
              computer: t("settings.machines.devices.connectComputer"),
              phone: t("settings.machines.devices.connectPhone"),
            })}
          </Text>
        </View>
      </View>
      <Button
        testID={partID("cancel")}
        variant="outline"
        size="lg"
        class="mx-auto min-h-12 w-full max-w-[384px] px-3.5"
        accessibilityLabel={t("mobile.instances.cancelEdit")}
        onPress={() => props.onCancel()}
      >
        <Icon name="close" class="size-[18px]" accessibilityElementsHidden />
        <Text>{t("mobile.instances.cancelEdit")}</Text>
      </Button>
    </View>
  ) : (
    <View testID={props.testID} class={`${overlayClass} bg-background`} accessibilityElementsHidden />
  );
}

export function MobileQrConnectionLoading(props: MobileQrConnectionLoadingProps) {
  const spin = createMotion({ enter: "spin", duration: 1000, ignoreReduceMotion: true });
  cleanup(() => spin.stop());

  return (
    <View
      testID={props.testID}
      accessibilityLiveRegion="polite"
      accessibilityLabel={t("mobile.connect.connecting")}
      class={`${overlayClass} flex-col items-center justify-center gap-5 bg-background px-6 text-foreground`}
    >
      <OpenChamberLogo width={96} height={96} isAnimated label={t("openChamberLogo.aria.logo")} />
      <View class="flex-row items-center gap-2 text-muted-foreground">
        <Image src={icons["loader-4"]} class="size-[18px] tint-current" style={{ transform: spin.transform }} accessibilityElementsHidden />
        <Text testID={props.testID ? `${props.testID}-label` : undefined} class="text-[13.5px] leading-[20px]">
          {t("mobile.connect.connecting")}
        </Text>
      </View>
    </View>
  );
}
