import { platform, signal, type Accessor } from "nsh";

import { usePwaDetection } from "@/hooks/usePwaDetection";
import { isDesktopShell, isWebRuntime } from "@/lib/desktop";
import { loadDesktopSettings } from "@/lib/persistence";

import { readInstallManifestAgain } from "../../../host/page";
import { useHook } from "../../../state/hooks/use-hook";
import type { OpenChamberVisualSettingsProps } from "../../../ui/open-chamber-visual-settings";

const SHOWN_DEFAULT_NAME = "OpenChamber - AI Coding Assistant";
const DEFAULT_NAME = "OpenChamber";

type WebInstall = Pick<OpenChamberVisualSettingsProps,
  "showPwaInstallName" | "showPwaOrientation" | "pwaAppName" | "defaultPwaAppName" | "pwaOrientation" | "applyInstallName" | "applyOrientation">;

export function webInstallData(): Accessor<WebInstall> {
  if (platform.os !== "web" || !isWebRuntime() || isDesktopShell()) return () => ({});
  const detected = useHook(() => usePwaDetection());
  const name = signal("");
  const orientation = signal<WebInstall["pwaOrientation"]>("system");
  void loadDesktopSettings().catch(() => null).then((settings) => {
    name.set((settings?.pwaAppName ?? "").trim().replace(/\s+/g, " ").slice(0, 64) || SHOWN_DEFAULT_NAME);
    const saved = settings?.pwaOrientation;
    orientation.set(saved === "portrait" || saved === "landscape" ? saved : "system");
  });
  return () => ({
    showPwaInstallName: detected().browserTab,
    showPwaOrientation: true,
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
