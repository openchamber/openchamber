import { computed } from "nsh";

import { parseModelIdentifier } from "@/lib/modelIdentifier";
import { isAutoModel } from "@/lib/routing/autoModel";
import type { RoutingConfig } from "@/lib/routing/routingApi";
import { useConfigStore } from "@/stores/useConfigStore";
import { useRoutingStore } from "@/stores/useRoutingStore";

import { select, track } from "../../state/bind";
import { RoutingPage } from "../../ui/routing-page";
import type { RoutingAccess } from "../../ui/routing-page";
import { jevAccessHost } from "./jev-access";

export function RoutingPageHost(props: { testID?: string }) {
  const routing = computed((): RoutingAccess => {
    const state = track(useRoutingStore);
    return {
      available: state.available,
      autoReady: state.autoReady,
      config: state.config,
      builtins: state.builtins,
      loaded: state.loaded,
      loadError: state.loadError,
      load: state.load,
      saveConfig: state.saveConfig,
    };
  });
  const defaultModel = select(useConfigStore, (state) => state.settingsDefaultModel);
  const defaultVariant = select(useConfigStore, (state) => state.settingsDefaultVariant);
  const defaultFallback = computed((): RoutingConfig["fallback"] => {
    const parsed = parseModelIdentifier(defaultModel());
    if (!parsed || isAutoModel(parsed.providerId, parsed.modelId)) return null;
    return { model: { providerID: parsed.providerId, modelID: parsed.modelId }, variant: defaultVariant() ?? null };
  });
  const jevAccess = jevAccessHost();
  return <RoutingPage testID={props.testID} routing={routing()} defaultFallback={defaultFallback()} jevAccess={jevAccess()} />;
}
