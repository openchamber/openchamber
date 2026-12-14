import { useState } from "react";

import { BlockBody, BlockLine } from "@/components/chat/message/parts/BlockLine";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { blockLineStates } from "../../../src/ui/block-line.states";
import type { BlockLineState } from "../../../src/ui/block-line.states";
import { Tagger } from "./tag";

function tagLine(strip: Element | null | undefined, id: string, visible = true) {
  for (const [part, element] of [["strip", strip], ["stroke", strip?.firstElementChild]] as const) {
    if (visible) element?.setAttribute("data-testid", `${id}-${part}`);
    else element?.removeAttribute("data-testid");
  }
}

function tagDetails(details: HTMLDetailsElement, id: string) {
  const panel = details.children[1];
  if (details.open) {
    panel?.setAttribute("data-testid", `${id}-panel`);
    panel?.lastElementChild?.setAttribute("data-testid", `${id}-text`);
  } else {
    panel?.removeAttribute("data-testid");
    panel?.lastElementChild?.removeAttribute("data-testid");
  }
  tagLine(panel?.firstElementChild, id, details.open);
}

function tagFixture(root: HTMLElement) {
  for (const { id, kind } of blockLineStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    if (frame instanceof HTMLDetailsElement) {
      tagDetails(frame, id);
    } else if (kind === "body") {
      const body = frame?.firstElementChild;
      body?.setAttribute("data-testid", `${id}-body`);
      tagLine(body?.firstElementChild, id);
    } else {
      tagLine(frame?.firstElementChild, id);
    }
  }
}

function CallbackCase({ state }: { state: Exclude<BlockLineState, { kind: "details" }> }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(true);
  const onToggle = () => setVisible(false);
  const isLine = state.kind === "line";
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      className={isLine ? "relative mx-2 h-6" : "relative"}
      style={{ width: state.width }}
    >
      {visible && (state.kind === "line" ? (
        <BlockLine topOffset={state.topOffset} bottomOffset={state.bottomOffset} onToggle={state.toggle ? onToggle : undefined} />
      ) : (
        <BlockBody onToggle={onToggle} style={{ opacity: state.opacity }}>
          {state.text === "" ? null : (
            <div data-testid={`${state.id}-text`} className="typography-meta text-start">
              {state.labelKey ? t(state.labelKey) : state.text}
            </div>
          )}
        </BlockBody>
      ))}
    </div>
  );
}

function DetailsCase({ state }: { state: Extract<BlockLineState, { kind: "details" }> }) {
  return (
    <details
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ width: state.width }}
      open={state.initiallyOpen}
      onToggle={(event) => tagDetails(event.currentTarget, state.id)}
    >
      <summary data-testid={`${state.id}-summary`} className="block cursor-pointer list-none py-1.5">
        <div data-testid={`${state.id}-label`} className="typography-meta text-start">{state.summary}</div>
      </summary>
      <div className="relative ms-2 ps-3 pb-1">
        <BlockLine bottomOffset={4} />
        <div className="typography-meta text-start">{state.text}</div>
      </div>
    </details>
  );
}

export function BlockLineFixture() {
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 p-4">
        <Tagger apply={tagFixture} />
        {blockLineStates.map((state) => state.kind === "details"
          ? <DetailsCase key={state.id} state={state} />
          : <CallbackCase key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
