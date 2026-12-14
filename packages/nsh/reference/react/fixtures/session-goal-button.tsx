import { SessionGoalButton, SessionGoalObjectiveCounter } from "@/components/chat/SessionGoalButton";
import { I18nProvider } from "@/lib/i18n";
import { useSessionGoalArmStore } from "@/stores/useSessionGoalArmStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  SESSION_GOAL_FOOTER_ICON_BUTTON_CLASS,
  SESSION_GOAL_ICON_SIZE_CLASS,
  sessionGoalButtonStates,
} from "../../../src/ui/session-goal-button.states";
import { Tagger } from "./tag";

let prepared = false;

function prepare() {
  if (prepared) return;
  prepared = true;
  useUIStore.setState({ sessionGoalEnabled: true });
  useSessionGoalArmStore.setState({ armed: true });
}

function tag(root: HTMLElement) {
  for (const { id } of sessionGoalButtonStates) {
    const unit = root.querySelector(`[data-testid="${id}"]`);
    unit?.querySelector("button")?.setAttribute("data-testid", `${id}-button`);
    unit?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-counter`);
  }
}

export function SessionGoalButtonFixture() {
  prepare();
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionGoalButtonStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <div data-testid={state.id} style={{ display: "flex", alignItems: "center" }}>
              {state.kind === "button" ? (
                <SessionGoalButton
                  sessionId={state.sessionId}
                  draftOpen={state.draftOpen}
                  withTooltip={state.withTooltip}
                  footerIconButtonClass={SESSION_GOAL_FOOTER_ICON_BUTTON_CLASS}
                  iconSizeClass={SESSION_GOAL_ICON_SIZE_CLASS}
                />
              ) : (
                <SessionGoalObjectiveCounter length={state.length} />
              )}
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
