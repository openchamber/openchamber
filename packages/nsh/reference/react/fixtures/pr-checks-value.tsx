import { PrChecksValue } from "@/components/chat/work-status/PrChecksValue";
import { I18nProvider } from "@/lib/i18n";

import { prChecksValueStates } from "../../../src/ui/pr-checks-value.states";
import { Tagger } from "./tag";

const tag = (fixture: HTMLElement) => {
  for (const { id } of prChecksValueStates) {
    const row = fixture.querySelector(`[data-testid="${id}"]`);
    row?.querySelector("[data-pr-checks-dot]")?.setAttribute("data-testid", `${id}-dot`);
    row?.querySelector("span[dir='auto']")?.setAttribute("data-testid", `${id}-value`);
  }
};

export function PrChecksValueFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {prChecksValueStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} className="typography-meta" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <PrChecksValue {...props} />
            </div>
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
