import { useState } from "react";

import { ClassificationProvidersPage } from "@/components/sections/classification/ClassificationProvidersPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useRoutingStore } from "@/stores/useRoutingStore";

import { CLASSIFICATION_FRAME, CLASSIFICATION_STATE } from "../../../src/ui/classification-providers-page.states";

export function ClassificationProvidersPageFixture() {
  useState(() => {
    const originalFetch = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      return path === "/api/config/settings" ? Promise.resolve(Response.json({ themeId: "openchamber" })) : originalFetch(request, init);
    };
    useRoutingStore.setState({ ...CLASSIFICATION_STATE, loaded: true, loadError: null, load: async () => undefined });
    return true;
  });
  return (
    <div data-testid="fixture" className="bg-background" style={{ ...CLASSIFICATION_FRAME, position: "relative" }}>
      <I18nProvider>
        <TooltipProvider>
          <ClassificationProvidersPage titleLeading={<span>‹</span>} onOpenProvider={() => undefined} />
        </TooltipProvider>
      </I18nProvider>
    </div>
  );
}
