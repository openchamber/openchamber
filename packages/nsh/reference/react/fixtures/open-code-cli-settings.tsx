import { useCallback } from "react";

import { OpenCodeCliSettings } from "@/components/sections/openchamber/OpenCodeCliSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { openCodeCliSettingsStates } from "../../../src/ui/open-code-cli-settings.states";
import { Tag, Tagger } from "./tag";

export function OpenCodeCliSettingsFixture() {
  const apply = useCallback((root: HTMLElement) => {
    for (const { id } of openCodeCliSettingsStates) {
      const section = root.querySelector(`[data-testid="${id}"]`);
      if (!section) continue;
      section.querySelector("input")?.setAttribute("data-testid", `${id}-binary`);
      const restart = section.querySelector('[data-settings-item="sessions.opencode-restart"]');
      const buttons = restart?.querySelectorAll("button");
      buttons?.[0]?.setAttribute("data-testid", `${id}-save`);
      buttons?.[1]?.setAttribute("data-testid", `${id}-restart`);
    }
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {openCodeCliSettingsStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <OpenCodeCliSettings />
              </Tag>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
