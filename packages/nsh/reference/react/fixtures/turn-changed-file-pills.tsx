import { TurnChangedFilePills } from "@/components/chat/message/body/TurnChangedFilePills";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { turnChangedFilePillsStates } from "../../../src/ui/turn-changed-file-pills.states";
import { Tagger } from "./tag";

function tagPills(root: HTMLElement) {
  for (const state of turnChangedFilePillsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    const children = Array.from(frame.children);
    const overflow = state.files.length > 4 ? children.pop() : undefined;
    overflow?.setAttribute("data-testid", `${state.id}-overflow`);
    children.forEach((child, index) => {
      child.setAttribute("data-testid", `${state.id}-file-${index}`);
      child.firstElementChild?.setAttribute("data-testid", `${state.id}-file-${index}-chip`);
    });
  }
}

export function TurnChangedFilePillsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagPills} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {turnChangedFilePillsStates.map((state) => (
            <div
              key={state.id}
              dir={state.direction}
              data-testid={`${state.id}-frame`}
              style={{ width: state.width, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}
            >
              <TurnChangedFilePills files={state.files} turnId={state.turnId} isLatestTurn={state.isLatestTurn} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
