import { useState } from "react";

import { ThemeImportButton } from "@/components/sections/openchamber/ThemeImportButton";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";

import { createWebAPIs } from "../../../../web/src/api/index";
import { themeImportButtonStates } from "../../../src/ui/theme-import-button.states";
import { Tagger } from "./tag";

const installerOf = (busy: boolean) => ({ busy, install: async () => true, dialog: null });

const tagButtons = (root: HTMLElement) => {
  for (const state of themeImportButtonStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"] [data-settings-item="appearance.import-theme"]`);
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    row.querySelector("button")?.setAttribute("data-testid", `${state.id}-button`);
  }
};

export function ThemeImportButtonFixture() {
  const [api] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={api}>
        <ThemeSystemProvider>
          <Tagger apply={tagButtons} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {themeImportButtonStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="@container" style={{ width: state.width }}>
                <ThemeImportButton installer={installerOf(state.installerBusy)} />
              </div>
            ))}
          </div>
        </ThemeSystemProvider>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}
