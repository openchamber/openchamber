import * as React from "react";

import { ToolScrollableSection } from "@/components/chat/message/parts/toolRow/ToolScrollableSection";

import {
  TOOL_SCROLLABLE_CELL_WIDTH,
  TOOL_SCROLLABLE_ROW_HEIGHT,
  TOOL_SCROLLABLE_SETTLE_MS,
  TOOL_SCROLLABLE_WIDE_TEXT,
  toolScrollableFollowStates,
  toolScrollableRowText,
  toolScrollableSizeStates,
  toolScrollableStates,
  type ToolScrollableState,
} from "../../../src/ui/tool-scrollable-section.states";

const frames = async (count: number) => {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
};

function tag(root: HTMLElement) {
  for (const { id } of toolScrollableStates) {
    const cell = root.querySelector<HTMLElement>(`[data-cell="${id}"]`);
    if (!cell) continue;
    cell.setAttribute("data-testid", `${id}-frame`);
    cell.querySelector('[data-scrollable="true"]')?.setAttribute("data-testid", id);
    for (const row of cell.querySelectorAll<HTMLElement>("[data-row]")) {
      row.setAttribute("data-testid", `${id}-row-${row.dataset.row}`);
    }
  }
}

function Cell({ state, onDone }: { state: ToolScrollableState; onDone: () => void }) {
  const [rows, setRows] = React.useState(state.rows);
  const [streaming, setStreaming] = React.useState(state.streaming === true);
  const cell = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let live = true;
    const check = (label: string, scroller: HTMLElement, expected: number) => {
      if (scroller.scrollTop !== expected) {
        console.error(`${state.id} ${label}: scrollTop ${scroller.scrollTop}, expected ${expected}`);
      }
    };
    void (async () => {
      await frames(2);
      const scroller = cell.current?.querySelector<HTMLElement>('[data-scrollable="true"]');
      if (!scroller || !live) return;
      if (state.scrollTop !== undefined) {
        scroller.scrollTop = state.scrollTop;
        await frames(2);
      }
      for (const [index, step] of (state.steps ?? []).entries()) {
        if (!live) return;
        if (step.do === "output") {
          setRows(step.rows);
          setStreaming(step.streaming);
        } else if (step.do === "scroll") {
          scroller.scrollTop = step.to === "end" ? scroller.scrollHeight : step.to;
        } else {
          scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: step.deltaY, bubbles: true, cancelable: true }));
        }
        await frames(2);
        check(`step ${index + 1} (${step.do})`, scroller, step.expect.scrollTop);
      }
      check("final", scroller, state.final.scrollTop);
      onDone();
    })();
    return () => {
      live = false;
    };
  }, [onDone, state]);

  return (
    <div ref={cell} data-cell={state.id} style={{ width: TOOL_SCROLLABLE_CELL_WIDTH }}>
      <ToolScrollableSection
        maxHeightClass={state.maxHeight}
        disableHorizontal={state.disableHorizontal}
        followKey={streaming ? `${state.id}:${rows}` : undefined}
      >
        {Array.from({ length: rows }, (_, row) => (
          <div
            key={row}
            data-row={row}
            className="typography-meta text-muted-foreground flex items-center px-2"
            style={{ height: TOOL_SCROLLABLE_ROW_HEIGHT, whiteSpace: "pre" }}
          >
            {state.wideRow && row === 0 ? TOOL_SCROLLABLE_WIDE_TEXT : toolScrollableRowText(row)}
          </div>
        ))}
      </ToolScrollableSection>
    </div>
  );
}

export function ToolScrollableSectionFixture() {
  const done = React.useRef(new Set<string>());
  const [settled, setSettled] = React.useState(false);

  const onDone = React.useMemo(
    () =>
      new Map(
        toolScrollableStates.map(({ id }) => [
          id,
          () => {
            done.current.add(id);
            if (done.current.size === toolScrollableStates.length) {
              setTimeout(() => setSettled(true), TOOL_SCROLLABLE_SETTLE_MS);
            }
          },
        ]),
      ),
    [],
  );

  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (settled && root) tag(root);
  }, [settled]);

  const row = (states: readonly ToolScrollableState[]) => (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 16 }}>
      {states.map((state) => (
        <Cell key={state.id} state={state} onDone={onDone.get(state.id) ?? (() => {})} />
      ))}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16 }}>
      {row(toolScrollableSizeStates)}
      {row(toolScrollableFollowStates)}
    </div>
  );
}
