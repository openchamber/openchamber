import { useState } from "react";

import { BlockBody, BlockLine } from "@/components/chat/message/parts/BlockLine";

import { toolBlockLineFixtureLayout, toolBlockLineStates } from "../../../src/ui/tool-block-line.states";
import type { ToolBlockLineState } from "../../../src/ui/tool-block-line.states";
import { Tagger } from "./tag";

function tag(element: Element | null | undefined, id: string, visible = true) {
  if (visible) element?.setAttribute("data-testid", id);
  else element?.removeAttribute("data-testid");
}

function tagLine(strip: Element | null | undefined, id: string, visible = true) {
  tag(strip, `${id}-strip`, visible);
  tag(strip?.firstElementChild, `${id}-stroke`, visible);
}

function tagDetails(details: HTMLDetailsElement, id: string) {
  // The unit dump reads every test ID, including those in a closed disclosure.
  const panel = details.children[1];
  tag(panel, `${id}-panel`, details.open);
  tagLine(panel?.firstElementChild, id, details.open);
  tag(panel?.lastElementChild, `${id}-text`, details.open);
}

function tagFixture(root: HTMLElement) {
  for (const { id, kind } of toolBlockLineStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    if (frame instanceof HTMLDetailsElement) {
      tagDetails(frame, id);
    } else if (kind === "body") {
      const body = frame?.firstElementChild;
      tag(body, `${id}-body`);
      tagLine(body?.firstElementChild, id);
    } else {
      tagLine(frame?.firstElementChild, id);
    }
  }
}

function CallbackCase({ state }: { state: Exclude<ToolBlockLineState, { kind: "details" }> }) {
  const [toggleCount, setToggleCount] = useState(0);
  const onToggle = () => setToggleCount((count) => count + 1);
  const isLine = state.kind === "line";

  return (
    <div
      dir={state.direction}
      data-testid={`${state.id}-frame`}
      data-toggle-count={toggleCount}
      className="relative"
      style={{ height: isLine ? toolBlockLineFixtureLayout.lineFrameHeight : undefined }}
    >
      {isLine ? (
        <BlockLine onToggle={onToggle} topOffset={state.topOffset} bottomOffset={state.bottomOffset} />
      ) : (
        <BlockBody onToggle={onToggle}>
          <div className="typography-meta" data-testid={`${state.id}-text`}>{state.text}</div>
        </BlockBody>
      )}
    </div>
  );
}

function DetailsCase({ state }: { state: Extract<ToolBlockLineState, { kind: "details" }> }) {
  return (
    <details
      dir={state.direction}
      data-testid={`${state.id}-frame`}
      open={state.initiallyOpen}
      onToggle={(event) => tagDetails(event.currentTarget, state.id)}
    >
      <summary data-testid={`${state.id}-summary`} className="cursor-pointer py-1.5 typography-meta">
        <span data-testid={`${state.id}-label`}>{state.summary}</span>
      </summary>
      <div className="relative ms-1 ps-3 pb-1">
        <BlockLine bottomOffset={toolBlockLineFixtureLayout.detailsBottomOffset} />
        <div className="typography-meta">{state.text}</div>
      </div>
    </details>
  );
}

export function ToolBlockLineFixture() {
  const { width, padding, gap } = toolBlockLineFixtureLayout;
  return (
    <div style={{ display: "flex", flexDirection: "column", width, padding, gap }}>
      <Tagger apply={tagFixture} />
      {toolBlockLineStates.map((state) => state.kind === "details"
        ? <DetailsCase key={state.id} state={state} />
        : <CallbackCase key={state.id} state={state} />
      )}
    </div>
  );
}
