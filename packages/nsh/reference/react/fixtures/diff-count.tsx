import { DiffCount } from "@/components/ui/diff-count";

import { diffCountHiddenState, diffCountStates } from "../../../src/ui/diff-count/diff-count.states";

const TYPOGRAPHY = { inherit: undefined, meta: "typography-meta", micro: "typography-micro" } as const;

export function DiffCountFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {[...diffCountStates, diffCountHiddenState].map((state) => (
        <div key={state.id} data-testid={state.id} className={TYPOGRAPHY[state.typography ?? "inherit"]} style={{ display: "flex" }}>
          <DiffCount
            added={state.added}
            removed={state.removed}
            hideZero={state.hideZero}
            className={TYPOGRAPHY[state.typography ?? "inherit"]}
          />
        </div>
      ))}
    </div>
  );
}
