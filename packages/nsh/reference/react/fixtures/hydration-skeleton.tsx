import * as React from "react";

import { HydrationSkeleton } from "@/components/chat/column/HydrationSkeleton";
import { CHAT_SCROLL_STYLE } from "@/components/chat/column/chatScrollStyle";
import { PauseClock } from "@/components/ui/pause-clock";

import { hydrationSkeletonStates } from "../../../src/ui/hydration-skeleton.states";

function stateFromHash() {
  return hydrationSkeletonStates.find(({ id }) => location.hash === `#${id}`) ?? hydrationSkeletonStates[0];
}

function tagSkeleton(skeleton: Element) {
  skeleton.setAttribute("data-testid", "hydration-skeleton");
  Array.from(skeleton.children).forEach((group, groupIndex) => {
    const groupId = `hydration-skeleton-group-${groupIndex + 1}`;
    group.setAttribute("data-testid", groupId);
    const column = group.firstElementChild;
    column?.setAttribute("data-testid", `${groupId}-column`);
    const [tools, text] = Array.from(column?.firstElementChild?.children ?? []);
    Array.from(tools?.children ?? []).forEach((row, rowIndex) => {
      const rowId = `${groupId}-tool-${rowIndex + 1}`;
      row.setAttribute("data-testid", rowId);
      const [icon, title, detail] = Array.from(row.children);
      icon?.setAttribute("data-testid", `${rowId}-icon`);
      title?.setAttribute("data-testid", `${rowId}-title`);
      detail?.setAttribute("data-testid", `${rowId}-detail`);
    });
    Array.from(text?.children ?? []).forEach((line, lineIndex) => {
      line.setAttribute("data-testid", `${groupId}-text-${lineIndex + 1}`);
    });
  });
}

export function HydrationSkeletonFixture() {
  const frame = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState(stateFromHash);
  const [capturedState, setCapturedState] = React.useState<typeof state | null>(null);
  const ready = capturedState === state;

  React.useLayoutEffect(() => {
    const skeleton = frame.current?.firstElementChild;
    if (skeleton) tagSkeleton(skeleton);

    const selectState = () => {
      setCapturedState(null);
      setState(stateFromHash());
    };
    window.addEventListener("hashchange", selectState);
    return () => window.removeEventListener("hashchange", selectState);
  }, []);

  React.useLayoutEffect(() => {
    const skeleton = frame.current?.firstElementChild;
    if (!skeleton || ready) return;

    const freezeAtPhase = () => {
      if (skeleton.classList.contains("waiting-dim") === (state.phase === "dim")) {
        setCapturedState(state);
      }
    };
    const observer = new MutationObserver(freezeAtPhase);
    observer.observe(skeleton, { attributes: true, attributeFilter: ["class"] });
    freezeAtPhase();
    return () => observer.disconnect();
  }, [ready, state]);

  return (
    <div
      ref={frame}
      data-hydration-skeleton-state={ready ? state.id : undefined}
      className="overflow-y-auto overflow-x-hidden bg-background pt-6"
      style={{ ...CHAT_SCROLL_STYLE, inlineSize: "100vw" }}
    >
      <PauseClock paused={ready && state.waiting}>
        <HydrationSkeleton waiting={state.waiting} />
      </PauseClock>
    </div>
  );
}
