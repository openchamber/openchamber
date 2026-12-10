import React from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import { collapsibleStates } from "../../../src/ui/collapsible.states";
import type { CollapsibleState } from "../../../src/ui/collapsible.states";

function Section({ state }: { state: CollapsibleState }) {
  const [open, setOpen] = React.useState(state.open);
  return (
    <Collapsible open={open} onOpenChange={setOpen} disabled={state.disabled}>
      <CollapsibleTrigger data-testid={`${state.id}-trigger`} className="typography-ui-label">
        {state.trigger}
      </CollapsibleTrigger>
      <CollapsibleContent data-testid={`${state.id}-content`} className="px-2 pt-1 typography-meta text-muted-foreground">
        {state.content}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function CollapsibleFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 16, width: 320 }}>
      {collapsibleStates.map((state) => (
        <Section key={state.id} state={state} />
      ))}
    </div>
  );
}
