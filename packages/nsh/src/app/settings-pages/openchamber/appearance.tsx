import type { Accessor } from "nsh";

import { useThemeVariantTabStore } from "@/components/sections/openchamber/themeVariantTab";
import { updateDesktopSettings } from "@/lib/persistence";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { titleBarChrome } from "../../../host/title-bar";
import { select } from "../../../state/bind";
import { useHook } from "../../../state/hooks/use-hook";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { webInstallData } from "./web-install";

export function appearanceData(): Accessor<OpenChamberChildSettings> {
  const animated = select(useSessionDisplayStore, (state) => state.animatedActivityIndicators);
  const variant = select(useThemeVariantTabStore, (state) => state.variant);
  const webFontsBlocked = useHook(() => useEnterpriseMode());
  const install = webInstallData();
  return () => ({
    visual: {
      ...install(),
      showWindowControlsPosition: titleBarChrome() === "frameless",
      saveSettings: async (patch) => { await updateDesktopSettings(patch); },
      animatedActivity: { value: animated(), onChange: (enabled) => useSessionDisplayStore.getState().setAnimatedActivityIndicators(enabled) },
      themeVariantTab: variant(),
      onThemeVariantTabChange: (next) => useThemeVariantTabStore.getState().setVariant(next),
      webFontsBlocked: webFontsBlocked(),
    },
  });
}
