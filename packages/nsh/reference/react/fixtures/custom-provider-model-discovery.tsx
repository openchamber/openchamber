import { CustomProviderModelDiscovery } from "@/components/sections/providers/CustomProviderModelDiscovery";
import { I18nProvider } from "@/lib/i18n";

import { customProviderModelDiscoveryStates } from "../../../src/ui/custom-provider-model-discovery.states";
import { Tagger } from "./tag";

function tagParts(fixture: HTMLElement) {
  for (const { id } of customProviderModelDiscoveryStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    root.setAttribute("data-testid", id);
    const parts = Array.from(root.children);
    const header = parts[0];
    const texts = header?.querySelectorAll(":scope > div > p");
    texts?.[0]?.setAttribute("data-testid", `${id}-title`);
    texts?.[1]?.setAttribute("data-testid", `${id}-counts`);
    header?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-toggle-all`);
    root.querySelector("input[placeholder]")?.setAttribute("data-testid", `${id}-search`);
    const list = parts[parts.length - 2];
    list?.setAttribute("data-testid", `${id}-list`);
    Array.from(list?.querySelectorAll('[role="button"][aria-pressed]') ?? []).forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-model-${index}`);
    });
    list?.querySelector("p.py-6")?.setAttribute("data-testid", `${id}-empty`);
    const buttons = parts[parts.length - 1]?.querySelectorAll("button");
    buttons?.[0]?.setAttribute("data-testid", `${id}-import`);
    buttons?.[1]?.setAttribute("data-testid", `${id}-cancel`);
  }
}

export function CustomProviderModelDiscoveryFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {customProviderModelDiscoveryStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <CustomProviderModelDiscovery
              models={state.models}
              existingIds={new Set(state.existingIds)}
              onAdd={() => undefined}
              onCancel={() => undefined}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
