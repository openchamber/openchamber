import { getToolIcon } from "@/components/chat/message/parts/toolPresentation";

import { toolPresentationStates } from "../../../src/ui/tool-presentation.states";
import { Tagger } from "./tag";

function tagIcons(root: HTMLElement) {
  for (const state of toolPresentationStates) {
    root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", state.id);
  }
}

export function ToolPresentationFixture() {
  return (
    <>
      <Tagger apply={tagIcons} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
        {toolPresentationStates.map((state) => (
          <div key={state.id} data-testid={`${state.id}-frame`} className="flex items-center gap-2 text-muted-foreground">
            {getToolIcon(state.tool, state.presentation ?? null)}
            <span className="typography-meta">{state.tool}</span>
          </div>
        ))}
      </div>
    </>
  );
}
