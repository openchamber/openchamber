import { UsageSidebar } from "@/components/sections/usage/UsageSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { QUOTA_PROVIDERS } from "@/lib/quota/providers";
import { useQuotaStore } from "@/stores/useQuotaStore";

import { USAGE_SIDEBAR_SELECTED, usageSidebarStates } from "../../../src/ui/usage-sidebar.states";
import { Tagger } from "./tag";

useQuotaStore.setState({ selectedProviderId: USAGE_SIDEBAR_SELECTED, displayMode: "usage", resetDisplay: "absolute" });

export function UsageSidebarFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {usageSidebarStates.map(({ id, width, height, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
              <UsageSidebar />
            </div>
          ))}
          <Tagger
            apply={(root) => {
              for (const { id } of usageSidebarStates) {
                const sidebar = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
                if (!sidebar) continue;
                sidebar.setAttribute("data-testid", id);
                sidebar.querySelector("h2")?.setAttribute("data-testid", `${id}-title`);
                sidebar.querySelector('button[aria-label="Refresh usage"]')?.setAttribute("data-testid", `${id}-refresh`);
                sidebar.querySelectorAll("div.group.relative").forEach((row, index) => {
                  const provider = QUOTA_PROVIDERS[index];
                  if (!provider) return;
                  row.setAttribute("data-testid", `${id}-provider-${provider.id}`);
                  row.querySelector("button")?.setAttribute("data-testid", `${id}-provider-${provider.id}-button`);
                });
              }
            }}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
