import { useState } from "react";

import { EnvironmentVariablesSettings } from "@/components/sections/openchamber/EnvironmentVariablesSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { ENVIRONMENT_SETTINGS_ID, environmentSettingsSnapshot } from "../../../src/ui/environment-variables-settings.states";

function installEnvironmentApi() {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).pathname.endsWith("/api/environment")) {
      return new Response(JSON.stringify(environmentSettingsSnapshot), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return original(input, init);
  };
  return true;
}

export function EnvironmentVariablesSettingsFixture() {
  useState(installEnvironmentApi);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div data-testid={ENVIRONMENT_SETTINGS_ID} style={{ width: 640, padding: 16 }}>
          <EnvironmentVariablesSettings />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
