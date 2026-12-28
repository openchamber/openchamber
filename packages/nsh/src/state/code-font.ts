import { computed, type Accessor } from "nsh";

import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "./bind";
import { registeredFamilies } from "./loaded-fonts";
import { resolveAppFontTokens } from "./theme-fonts";

export function codeFontFamily(): Accessor<string> {
  const monoFont = select(useUIStore, (state) => state.monoFont);
  const customMonoFont = select(useUIStore, (state) => state.customMonoFont);
  const policyEnterprise = select(useEnterprisePolicyStore, (state) => state.enterpriseMode);
  const routingEnterprise = select(useRoutingStore, (state) => state.enterpriseMode);
  return computed(() => resolveAppFontTokens(
    { uiFont: "system", customUiFont: "", monoFont: monoFont(), customMonoFont: customMonoFont() },
    policyEnterprise() || routingEnterprise(),
    registeredFamilies(),
  )["font-mono"]);
}
