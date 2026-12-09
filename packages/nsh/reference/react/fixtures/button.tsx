import { Button } from "@/components/ui/button";

import { buttonRows } from "../../../src/ui/button.states";

export function ButtonFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      {buttonRows.map((row) => (
        <div key={row[0].variant} style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}>
          {row.map((state) => (
            <Button
              key={state.id}
              data-testid={state.id}
              variant={state.variant}
              size={state.size}
              disabled={state.disabled}
              aria-pressed={state.pressed}
            >
              {state.label}
            </Button>
          ))}
        </div>
      ))}
    </div>
  );
}
