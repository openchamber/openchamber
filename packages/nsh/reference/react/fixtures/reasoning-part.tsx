import { useCallback } from "react";

import ReasoningPart from "@/components/chat/message/parts/ReasoningPart";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { reasoningPartOf, reasoningPartStates } from "../../../src/ui/reasoning-part.states";
import { Tagger } from "./tag";

export function ReasoningPartFixture() {
  const apply = useCallback((root: HTMLElement) => {
    for (const { id } of reasoningPartStates) {
      const block = root.querySelector(`[data-testid="${id}"]`)?.firstElementChild;
      if (!block) continue;
      block.setAttribute("data-testid", `${id}-block`);
      block.querySelector("[role=button]")?.setAttribute("data-testid", `${id}-block-toggle`);
    }
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {reasoningPartStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} className="flex flex-col">
                <ReasoningPart part={reasoningPartOf(state)} messageId={`msg-${state.id}`} streamPhase={state.streamPhase} />
              </div>
            </div>
          ))}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
