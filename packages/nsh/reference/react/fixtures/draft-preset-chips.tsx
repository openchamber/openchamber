import * as React from "react";

import { DraftPresetChips } from "@/components/chat/DraftPresetChips";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { DRAFT_PRESET_STARTERS, draftPresetChipsStates } from "../../../src/ui/draft-preset-chips.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tagChips(root: HTMLElement) {
  for (const state of draftPresetChipsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const outer = frame?.firstElementChild;
    outer?.setAttribute("data-testid", state.id);
    const row = outer?.firstElementChild?.firstElementChild;
    row?.setAttribute("data-testid", `${state.id}-row`);
    Array.from(row?.querySelectorAll("[data-starter-chip]") ?? []).forEach((chip, index) => {
      chip.setAttribute("data-testid", `${state.id}-chip-${index}`);
      chip.querySelector("button")?.setAttribute("data-testid", `${state.id}-chip-${index}-run`);
    });
    row?.querySelector("[data-starter-add] button")?.setAttribute("data-testid", `${state.id}-add`);
  }
}

export function DraftPresetChipsFixture() {
  React.useState(() => {
    useUIStore.setState({ draftStartersVisible: true, globalDraftStarters: DRAFT_PRESET_STARTERS });
    return null;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagChips} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {draftPresetChipsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <DraftPresetChips onSubmit={noop} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
