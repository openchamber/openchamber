import * as React from "react";

import { SessionTreeGuides } from "@/components/session/sidebar/sessions/SessionTreeGuides";
import { FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";

import {
  sessionTreeGuideStates,
  sessionTreeGuideDisclosureId,
  sessionTreeGuideRowId,
  sessionTreeGuideSpanId,
  sessionTreeGuideTitleId,
  sessionTreeGuidesOf,
  type SessionTreeGuideState,
} from "../../../src/ui/session-tree-guides.states";

function GuideRow({ state }: { state: SessionTreeGuideState }) {
  const guides = sessionTreeGuidesOf(state);
  const lastGuide = guides[guides.length - 1];
  const rowLevel = lastGuide?.level ?? 0;
  const slotInset = state.slotStartPx + Math.max(0, rowLevel - 1) * FILE_TREE_INDENT_PX;
  const [activations, setActivations] = React.useState(0);
  const [disclosureActivations, setDisclosureActivations] = React.useState(0);
  const [hovered, setHovered] = React.useState(false);

  return (
    <div
      data-testid={sessionTreeGuideRowId(state.id)}
      data-activation-count={activations}
      data-hovered={hovered ? "true" : "false"}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onClick={() => setActivations((count) => count + 1)}
      className="relative flex h-full w-full cursor-pointer items-center rounded-md bg-surface-elevated text-foreground typography-ui-label hover:bg-interactive-hover/60"
      style={{ paddingInlineStart: slotInset + 20 }}
    >
      <span data-testid={sessionTreeGuideTitleId(state.id)}>{state.title}</span>
      {guides.length > 0 ? (
        <button
          type="button"
          data-testid={sessionTreeGuideDisclosureId(state.id)}
          data-activation-count={disclosureActivations}
          aria-label={`Toggle ${state.title}`}
          onClick={(event) => {
            event.stopPropagation();
            setDisclosureActivations((count) => count + 1);
          }}
          className="absolute rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ insetInlineStart: slotInset, top: "50%", width: 14, height: 16, transform: "translateY(-50%)" }}
        />
      ) : null}
    </div>
  );
}

export function SessionTreeGuidesFixture() {
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    for (const state of sessionTreeGuideStates) {
      const container = root.querySelector<HTMLElement>(`[data-testid="${state.id}"]`);
      if (!container) continue;
      const spans = container.querySelectorAll<HTMLElement>('span[aria-hidden="true"]');
      sessionTreeGuidesOf(state).forEach((guide, index) => {
        spans[index]?.setAttribute("data-testid", sessionTreeGuideSpanId(state.id, guide));
      });
    }
  }, []);

  return (
    <div ref={rootRef} style={{ display: "flex", flexDirection: "column", gap: 8, padding: 16 }}>
      {sessionTreeGuideStates.map((state) => (
        <div
          key={state.id}
          data-testid={state.id}
          dir={state.direction}
          className="relative flow-root"
          style={{ width: state.width, height: state.height }}
        >
          <GuideRow state={state} />
          <SessionTreeGuides guides={sessionTreeGuidesOf(state)} slotStartPx={state.slotStartPx} />
        </div>
      ))}
    </div>
  );
}
