import { useState } from "react";

import {
  GeneralConnectionAndPrivacySettings,
  GeneralFilesAndTerminalSettings,
  GeneralInterfaceSettings,
} from "@/components/sections/openchamber/GeneralWorkspaceSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { createWebAPIs } from "../../../../web/src/api/index";

import { generalWorkspaceSettingsStates } from "../../../src/ui/general-workspace-settings.states";

export function GeneralWorkspaceSettingsFixture() {
  const [api] = useState(() => {
    const web = createWebAPIs();
    return { ...web, terminal: { ...web.terminal, listShells: undefined } };
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {generalWorkspaceSettingsStates.map(({ id, width, direction }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <div data-testid={id}>
                  <GeneralInterfaceSettings />
                  <GeneralFilesAndTerminalSettings />
                  <GeneralConnectionAndPrivacySettings />
                </div>
              </div>
            ))}
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
