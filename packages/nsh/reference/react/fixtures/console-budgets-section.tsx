import { ConsoleBudgetsSection } from "@/components/sections/usage/ConsoleBudgetsSection";
import { I18nProvider } from "@/lib/i18n";

import { consoleBudgetsSectionStates } from "../../../src/ui/console-budgets-section.states";
import { Tag, Tagger } from "./tag";

const tagAll = (root: HTMLElement) => {
  for (const state of consoleBudgetsSectionStates) {
    const section = root.querySelector(`[data-testid="${state.id}"]`);
    if (!section) continue;
    const rows = [...section.querySelectorAll("div.py-3")];
    state.consoleBudgets.budgets.forEach((budget, index) => {
      const row = rows[index];
      if (!row) return;
      const id = `${state.id}-budget-${budget.id}`;
      const set = (element: Element | null | undefined, testID: string) => {
        if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
      };
      set(row, id);
      const labels = row.querySelectorAll(":scope > div:first-child > div:first-child > span");
      set(labels[0], `${id}-label`);
      set(labels[1], `${id}-sharing`);
      set(row.querySelector(":scope > div:first-child > div:last-child"), `${id}-left`);
      const footer = row.querySelectorAll(":scope > div:last-child > div:last-child > span");
      set(footer[0], `${id}-reset`);
      set(footer[1], `${id}-spent`);
    });
  }
};

export function ConsoleBudgetsSectionFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {consoleBudgetsSectionStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Tag id={state.id}>
              <ConsoleBudgetsSection consoleBudgets={state.consoleBudgets} />
            </Tag>
          </div>
        ))}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
