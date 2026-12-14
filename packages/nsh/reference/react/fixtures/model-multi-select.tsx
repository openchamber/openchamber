import * as React from "react";

import { ModelMultiSelect } from "@/components/multirun/ModelMultiSelect";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { modelMultiSelectProviders, modelMultiSelectStates } from "../../../src/ui/model-multi-select.states";
import { PortalsInFixture } from "./portals";

useConfigStore.setState({ providers: modelMultiSelectProviders });

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = () => {
  const root = document.body;
  for (const { id, props } of modelMultiSelectStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
    const outer = frame?.firstElementChild;
    if (!frame || !outer) continue;
    tag(outer, id);
    tag(outer.querySelector("div.relative button"), `${id}-add`);
    const rows = outer.querySelectorAll<HTMLElement>(":scope > div > div.flex-col > div");
    rows.forEach((row, index) => {
      tag(row, `${id}-row-${index}`);
      const chip = row.firstElementChild;
      tag(chip, `${id}-chip-${index}`);
      tag(chip?.querySelector("span"), `${id}-chip-${index}-label`);
      tag(chip?.querySelector("button"), `${id}-chip-${index}-remove`);
      tag(row.querySelector('[data-slot="select-trigger"]'), `${id}-variant-${index}`);
    });
    if (props.minModels !== undefined) tag(outer.querySelector(":scope > p"), `${id}-validation`);
    tag(outer.querySelector("div.relative > div.rounded-xl"), `${id}-popup`);
  }
  tag(document.querySelector('[data-slot="tooltip-content"]'), "model-multi-select-tooltip-add-tooltip");
};

function TagParts() {
  React.useLayoutEffect(() => {
    tagAll();
    const observer = new MutationObserver(tagAll);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ModelMultiSelectFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {modelMultiSelectStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <ModelMultiSelect {...props} onAdd={() => undefined} onRemove={() => undefined} onUpdate={() => undefined} />
            </div>
          ))}
          <TagParts />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
