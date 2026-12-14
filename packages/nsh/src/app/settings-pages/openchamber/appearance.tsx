import type { Accessor } from "nsh";

import { useThemeVariantTabStore } from "@/components/sections/openchamber/themeVariantTab";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { select } from "../../../state/bind";
import { useHook } from "../../../state/hooks/use-hook";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";

export function appearanceData(): Accessor<OpenChamberChildSettings> {
  const animated = select(useSessionDisplayStore, (state) => state.animatedActivityIndicators);
  const variant = select(useThemeVariantTabStore, (state) => state.variant);
  const webFontsBlocked = useHook(() => useEnterpriseMode());
  return () => ({
    visual: {
      animatedActivity: { value: animated(), onChange: (enabled) => useSessionDisplayStore.getState().setAnimatedActivityIndicators(enabled) },
      themeVariantTab: variant(),
      onThemeVariantTabChange: (next) => useThemeVariantTabStore.getState().setVariant(next),
      webFontsBlocked: webFontsBlocked(),
    },
  });
}
