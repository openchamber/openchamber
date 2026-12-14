import { useLayoutEffect, useState } from "react";

import { DefaultsSettings, SessionContextSettings } from "@/components/sections/openchamber/DefaultsSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { DEFAULTS_SETTINGS_ID, DEFAULTS_SETTINGS_WIDTH, SESSION_CONTEXT_SETTINGS_ID, defaultsSettingsSaved } from "../../../src/ui/defaults-settings.states";

export function DefaultsSettingsFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (path === "/api/config/settings") return Promise.resolve(Response.json(defaultsSettingsSaved));
      return original(request, init);
    };
    setReady(true);
    return () => { window.fetch = original; };
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div data-testid={`${DEFAULTS_SETTINGS_ID}-frame`} style={{ width: DEFAULTS_SETTINGS_WIDTH }}>
            <div data-testid={DEFAULTS_SETTINGS_ID}><DefaultsSettings /></div>
          </div>
          <div data-testid={`${SESSION_CONTEXT_SETTINGS_ID}-frame`} style={{ width: DEFAULTS_SETTINGS_WIDTH }}>
            <div data-testid={SESSION_CONTEXT_SETTINGS_ID}><SessionContextSettings /></div>
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
