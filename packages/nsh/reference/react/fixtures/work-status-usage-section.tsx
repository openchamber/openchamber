import * as React from "react";

import { WorkStatusUsageSection } from "@/components/chat/work-status/WorkStatusUsageSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { quotaScopeKey, useQuotaStore } from "@/stores/useQuotaStore";

import { workStatusUsageSectionState } from "../../../src/ui/work-status-usage-section.states";

const state = workStatusUsageSectionState(new URLSearchParams(location.search).get("unit") ?? undefined);

// SAFETY: the section reads only runtime.isVSCode from the runtime APIs.
const runtimeApis = { runtime: { platform: "web", isDesktop: false, isVSCode: false } } as RuntimeAPIs;

useQuotaStore.setState({
  savedDropdownProviderIds: state.results.map((result) => result.providerId),
  scopes: {
    [quotaScopeKey(null)]: {
      results: state.results,
      extensionProviders: [],
      loadedRuntimeKey: "local",
      isLoading: false,
      isFetchingProvider: {},
      lastUpdated: 0,
      error: null,
      refreshErrors: {},
      unavailable: state.stale ? { code: "unreachable", message: "" } : null,
    },
  },
});

export function WorkStatusUsageSectionFixture() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    frame?.firstElementChild?.setAttribute("data-testid", state.id);
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={runtimeApis}>
          <div style={{ padding: 16 }}>
            <div ref={setFrame} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <WorkStatusUsageSection directory={null} visible={false} />
            </div>
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
