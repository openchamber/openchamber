import { SourceControlProviderCard } from "@/components/sections/integrations/SourceControlProviderCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider } from "@/lib/i18n";
import { createWebAPIs } from "../../../../web/src/api/index";

import { acmeFixtureDescriptor, sourceControlProviderCardStates } from "../../../src/ui/source-control-provider-card.states";
import { Tagger } from "./tag";

const web = createWebAPIs();
const pending = () => new Promise<never>(() => {});
registerRuntimeAPIs({ ...web, sourceControl: { ...web.sourceControl, authInstances: pending, authStatus: pending } });

export function SourceControlProviderCardFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sourceControlProviderCardStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <SourceControlProviderCard descriptor={acmeFixtureDescriptor} />
            </div>
          ))}
          <Tagger
            apply={(root) => {
              for (const { id } of sourceControlProviderCardStates) {
                const frame = root.querySelector(`[data-testid="${id}-frame"]`);
                const card = frame?.querySelector('[data-settings-item="integrations.source-control.acme"]');
                if (!card) continue;
                card.setAttribute("data-testid", id);
                const buttons = [...card.querySelectorAll("button")];
                buttons[0]?.setAttribute("data-testid", `${id}-trigger`);
                buttons.find((button) => button.textContent?.trim() === "Add instance")?.setAttribute("data-testid", `${id}-add-instance`);
              }
            }}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
