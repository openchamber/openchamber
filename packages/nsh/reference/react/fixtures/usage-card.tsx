import { UsageCard } from "@/components/sections/usage/UsageCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { usageCardStates } from "../../../src/ui/usage-card.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tagCards(root: HTMLElement) {
  for (const state of usageCardStates) {
    const card = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!card) continue;
    card.setAttribute("data-testid", state.id);
    const header = card.firstElementChild;
    header?.querySelector(".typography-ui-label")?.setAttribute("data-testid", `${state.id}-title`);
    header?.lastElementChild?.lastElementChild?.setAttribute("data-testid", `${state.id}-value`);
    const after = card.children[1];
    if (after) after.setAttribute("data-testid", state.window.usedPercent !== null ? `${state.id}-bar` : `${state.id}-reset`);
  }
}

export function UsageCardFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagCards} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {usageCardStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", flexDirection: "column" }}>
              <UsageCard
                title={state.title}
                window={state.window}
                subtitle={state.subtitle}
                showToggle={state.showToggle}
                toggleEnabled={state.toggleEnabled}
                onToggle={noop}
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
