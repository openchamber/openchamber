import { WorktreeSectionContent } from "@/components/sections/openchamber/WorktreeSectionContent";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { worktreeSectionContentStates } from "../../../src/ui/worktree-section-content.states";
import { Tagger } from "./tag";

function tagParts(fixture: HTMLElement) {
  for (const { id } of worktreeSectionContentStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    root.setAttribute("data-testid", id);
    root.querySelector("p.typography-meta")?.setAttribute("data-testid", `${id}-state`);
  }
}

export function WorktreeSectionContentFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {worktreeSectionContentStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <WorktreeSectionContent projectRef={state.projectRef} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
