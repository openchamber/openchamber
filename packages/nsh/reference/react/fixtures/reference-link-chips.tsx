import { withReferenceLinkChips } from "@/components/chat/message/parts/referenceLinkChips";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { referenceChips, referenceLinkChipsStates, referenceLinkStarts } from "../../../src/ui/reference-link-chips.states";
import { Tagger } from "./tag";

function tagChips(root: HTMLElement) {
  for (const state of referenceLinkChipsStates) {
    const line = root.querySelector(`[data-testid="${state.id}"]`);
    const starts = state.withChips ? referenceLinkStarts(state.text) : [];
    Array.from(line?.querySelectorAll("button") ?? []).forEach((chip, index) => {
      const start = starts[index];
      if (start !== undefined) chip.setAttribute("data-testid", `${state.id}-${start}`);
    });
  }
}

export function ReferenceLinkChipsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagChips} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {referenceLinkChipsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} style={{ fontSize: 14, lineHeight: "22px" }}>
                {withReferenceLinkChips(state.text, state.withChips ? referenceChips : new Map(), state.id)}
              </div>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
