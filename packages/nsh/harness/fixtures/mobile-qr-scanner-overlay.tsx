import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MobileQrConnectionLoading, MobileQrScannerOverlay } from "../../src/ui/mobile-qr-scanner-overlay";
import { mobileQrScannerFixtureSize, mobileQrScannerOverlayStates } from "../../src/ui/mobile-qr-scanner-overlay.states";
import { probe } from "../probe";

type FrameProps = { state: (typeof mobileQrScannerOverlayStates)[number] };

function ScannerFrame({ state }: FrameProps) {
  const { id, mode, ...placement } = state;
  const dismissed = signal(false);
  const onCancel = () => {
    probe(`${id}:onCancel`)();
    dismissed.set(true);
  };
  return (
    <View testID={`${id}-frame`} class="absolute bg-muted" style={placement}>
      <If when={!dismissed()}>
        {mode === "loading"
          ? <MobileQrConnectionLoading testID={id} />
          : <MobileQrScannerOverlay testID={id} onCancel={onCancel} qrScanDrawsOwnScreen={mode === "scanner"} />}
      </If>
      <If when={dismissed()}>
        <View testID={`${id}-dismissed`} class="absolute inset-0" />
      </If>
    </View>
  );
}

export function MobileQrScannerOverlayFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale("ar").then((loaded) => ready.set(loaded));
  return (
    <If when={ready()}>
      <View testID="fixture" class="relative bg-background text-foreground antialiased" style={{ ...mobileQrScannerFixtureSize, direction: "ltr" }}>
        {mobileQrScannerOverlayStates.map((state) => <ScannerFrame state={state} />)}
      </View>
    </If>
  );
}
