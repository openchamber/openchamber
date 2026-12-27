import { cleanup, platform, signal, type Accessor } from "nsh";

import { usePwaDetection } from "@/hooks/usePwaDetection";
import { isDesktopShell, isWebRuntime } from "@/lib/desktop";
import { normalizeMobileKeyboardMode } from "@/lib/mobileKeyboardMode";
import { useUIStore } from "@/stores/useUIStore";

import { heldSettings, readSettings } from "../../../host/held-settings";
import { readInstallManifestAgain } from "../../../host/page";
import { useHook } from "../../../state/hooks/use-hook";
import type { OpenChamberVisualSettingsProps } from "../../../ui/open-chamber-visual-settings";

const SHOWN_DEFAULT_NAME = "OpenChamber - AI Coding Assistant";
const DEFAULT_NAME = "OpenChamber";

type WebInstall = Pick<OpenChamberVisualSettingsProps,
  "showPwaInstallName" | "showPwaOrientation" | "showMobileKeyboardMode" | "pwaAppName" | "defaultPwaAppName" | "pwaOrientation" | "applyInstallName" | "applyOrientation">;

export function webInstallData(): Accessor<WebInstall> {
  if (platform.os !== "web" || !isWebRuntime() || isDesktopShell()) return () => ({});
  const detected = useHook(() => usePwaDetection());
  const name = signal("");
  const orientation = signal<WebInstall["pwaOrientation"]>("system");
  cleanup(heldSettings.follow(readSettings, ({ pwaAppName, pwaOrientation, mobileKeyboardMode }) => {
    useUIStore.getState().setMobileKeyboardMode(normalizeMobileKeyboardMode(mobileKeyboardMode));
    name.set((pwaAppName ?? "").trim().replace(/\s+/g, " ").slice(0, 64) || SHOWN_DEFAULT_NAME);
    orientation.set(pwaOrientation === "portrait" || pwaOrientation === "landscape" ? pwaOrientation : "system");
  }, () => { if (!name()) name.set(SHOWN_DEFAULT_NAME); }));
  return () => ({
    showPwaInstallName: detected().browserTab,
    showPwaOrientation: true,
    showMobileKeyboardMode: true,
    pwaAppName: name(),
    defaultPwaAppName: SHOWN_DEFAULT_NAME,
    pwaOrientation: orientation(),
    applyInstallName: (next) => {
      readInstallManifestAgain({ appName: next });
      return next || DEFAULT_NAME;
    },
    applyOrientation: (next) => {
      readInstallManifestAgain({ orientation: next });
      return next;
    },
  });
}
