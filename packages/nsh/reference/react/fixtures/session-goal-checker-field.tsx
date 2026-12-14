import { SessionGoalCheckerField, SessionGoalMaxTurnsField } from "@/components/sections/openchamber/SessionGoalCheckerField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { sessionGoalFieldStates } from "../../../src/ui/session-goal-checker-field.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const states = sessionGoalFieldStates.filter((state) => !state.behaviorOnly);

function tag(root: HTMLElement) {
  for (const state of states) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const field = frame?.firstElementChild;
    field?.setAttribute("data-testid", state.id);
    if (state.field === "max-turns") {
      const buttons = frame?.querySelectorAll("button") ?? [];
      buttons[buttons.length - 1]?.setAttribute("data-testid", `${state.id}-reset`);
    } else {
      field?.querySelector(":scope > p")?.setAttribute("data-testid", `${state.id}-note`);
    }
  }
}

export function SessionGoalCheckerFieldFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {states.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              {state.field === "checker" ? <SessionGoalCheckerField disabled={state.disabled} /> : <SessionGoalMaxTurnsField disabled={state.disabled} />}
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
