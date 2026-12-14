import { ModelPickerSectionRail } from "@/components/model-picker/ModelPickerSectionRail";

import { modelPickerSectionRailStates } from "../../../src/ui/model-picker-section-rail.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const tagRails = (root: HTMLElement) => {
  for (const { id } of modelPickerSectionRailStates) {
    const rail = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"] [data-model-picker-rail]`);
    if (!rail) continue;
    rail.setAttribute("data-testid", id);
    for (const button of rail.querySelectorAll<HTMLElement>("[data-model-picker-rail-section]")) {
      button.setAttribute("data-testid", `${id}-${button.dataset.modelPickerRailSection}`);
    }
    for (const child of rail.children) {
      if (child.getAttribute("aria-hidden") === "true") child.setAttribute("data-testid", `${id}-separator`);
      else if (child.tagName === "DIV") child.setAttribute("data-testid", `${id}-providers`);
    }
  }
};

export function ModelPickerSectionRailFixture() {
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {modelPickerSectionRailStates.map(({ id, width, height, direction, reorder, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width, height }}>
            <ModelPickerSectionRail
              {...props}
              onJump={() => undefined}
              onReorderProvider={reorder ? () => undefined : undefined}
            />
          </div>
        ))}
      </div>
      <Tagger apply={tagRails} />
    </LogoProviders>
  );
}
