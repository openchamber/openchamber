import { Switch } from "@/components/ui/switch";

import { switchRows, switchRtlRow } from "../../../src/ui/switch.states";

export function SwitchFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      {[...switchRows, switchRtlRow].map((row) => (
        <div key={row[0].id} dir={row === switchRtlRow ? "rtl" : undefined} style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 16 }}>
          {row.map((state) => (
            <Switch
              ref={(el: HTMLElement | null) => {
                const thumb = el?.firstElementChild;
                thumb?.setAttribute("data-testid", `${state.id}-thumb`);
                thumb?.querySelector("svg")?.setAttribute("data-testid", `${state.id}-spinner`);
              }}
              key={state.id}
              data-testid={state.id}
              checked={state.checked}
              disabled={state.disabled}
              loading={state.loading}
              size={state.size}
              aria-label={state.label}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
