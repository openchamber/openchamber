import { ProviderConnectPicker } from "@/components/sections/providers/ProviderConnectPicker";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { providerConnectPickerStates } from "../../../src/ui/provider-connect-picker.states";
import { Tag, Tagger } from "./tag";

const tagParts = (root: HTMLElement) => {
  for (const { id, providers } of providerConnectPickerStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    if (!providers) {
      tag(unit.querySelector("p"), "state");
      continue;
    }
    tag(unit.firstElementChild, "search");
    const sections = [...unit.querySelectorAll(":scope > section, :scope > div > section")];
    const searching = Boolean(unit.querySelector("input")?.value.trim());
    if (searching) {
      const grid = unit.querySelector(".grid");
      tag(grid, "results");
      [...(grid?.children ?? [])].forEach((row, index, rows) => {
        const custom = index === rows.length - 1 && row.textContent === "Custom provider";
        tag(row, custom ? "result-custom" : `result-${index}`);
      });
      tag([...unit.querySelectorAll("p")].find((paragraph) => paragraph.textContent === "No providers found"), "no-results");
      continue;
    }
    tag(sections[0], "popular");
    const cards = sections[0]?.querySelector(".grid");
    tag(cards, "cards");
    tag(sections[1], "all");
    tag(sections[1]?.querySelector(":scope button, :scope > div button"), "show-all");
    const others = sections[1]?.querySelector(".grid");
    tag(others, "others");
    [...(others?.children ?? [])].forEach((row, index) => tag(row, `other-${index}`));
  }
};

export function ProviderConnectPickerFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {providerConnectPickerStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, containerType: "inline-size" }}>
              <Tag id={state.id}>
                <div>
                  <ProviderConnectPicker
                    providers={state.providers}
                    loadFailed={state.loadFailed}
                    onSelect={() => undefined}
                    onSelectCustom={state.custom ? () => undefined : null}
                  />
                </div>
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
