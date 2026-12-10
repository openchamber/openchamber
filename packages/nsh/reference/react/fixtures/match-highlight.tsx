import { MatchHighlight } from "@/components/ui/MatchHighlight";

import { matchHighlightStates, matchSegments } from "../../../src/ui/match-highlight/match-highlight.states";

export function MatchHighlightFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {matchHighlightStates.map((state) => (
        <span
          key={state.id}
          data-testid={state.id}
          className={state.typography === "label" ? "typography-ui-label text-foreground" : "typography-meta text-muted-foreground"}
        >
          <MatchHighlight segments={matchSegments(state.text, state.ranges)} />
        </span>
      ))}
    </div>
  );
}
