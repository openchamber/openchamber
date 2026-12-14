import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { StreamingPlainTextOutput } from "@/components/chat/message/parts/toolRow/StreamingPlainTextOutput";
import { ToolPartErrorBoundary } from "@/components/chat/message/parts/toolRow/ToolPartErrorBoundary";
import { TOOL_PART_ERROR_CLASS } from "@/components/chat/message/parts/toolRow/toolRowStyles";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { getToolMetadata } from "@/lib/toolHelpers";

import {
  toolBoundaryAdvance, toolBoundaryId as id, toolBoundaryPeer as peer, toolBoundaryStates as states,
} from "../../../src/ui/tool-part-error-boundary.states";
import { Tagger } from "./tag";

function ThrowToolError({ message }: { message: string }): never {
  throw new Error(message);
}

function tagParts(root: HTMLElement) {
  const primary = root.querySelector(`[data-testid="${id}-primary"]`);
  primary?.querySelector("pre")?.setAttribute("data-testid", `${id}-output`);
  const fallback = primary?.querySelector(":scope > div:has(svg)");
  fallback?.setAttribute("data-testid", `${id}-fallback`);
  for (const [prefix, row] of [
    [`${id}-fallback`, fallback],
    [`${id}-portal`, root.querySelector(`[data-testid="${id}-portal"]`)],
  ] as const) {
    row?.querySelector("svg")?.setAttribute("data-testid", `${prefix}-icon`);
    row?.querySelector("span")?.setAttribute("data-testid", `${prefix}-title`);
    row?.querySelector("span[title]")?.setAttribute("data-testid", `${prefix}-description`);
  }
}

function BoundaryRows() {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const [primaryCalls, setPrimaryCalls] = useState<boolean[]>([]);
  const [peerCalls, setPeerCalls] = useState<boolean[]>([]);
  const state = states[index];
  const errorLabel = t("chat.toolPart.error");

  useLayoutEffect(() => {
    const element = frame.current;
    const advance = () => setIndex(current => Math.min(current + 1, states.length - 1));
    element?.addEventListener(toolBoundaryAdvance, advance);
    return () => element?.removeEventListener(toolBoundaryAdvance, advance);
  }, []);

  return (
    <div ref={frame} data-testid={id} data-state={state.id}>
      <div data-testid={`${id}-primary`} data-failure-calls={primaryCalls.join(",")}>
        <ToolPartErrorBoundary
          toolName="shell"
          displayName={getToolMetadata("shell").displayName}
          errorLabel={errorLabel}
          resetKey={state.resetKey}
          onFailureChange={failed => setPrimaryCalls(calls => [...calls, failed])}
        >
          {state.error !== null ? <ThrowToolError message={state.error} /> : (
            <div className="typography-code text-muted-foreground">
              <StreamingPlainTextOutput output={state.output} />
            </div>
          )}
        </ToolPartErrorBoundary>
      </div>
      <div ref={setHost} data-testid={`${id}-portal`} data-failure-calls={peerCalls.join(",")} className={TOOL_PART_ERROR_CLASS} />
      {host && (
        <ToolPartErrorBoundary
          toolName={peer.tool}
          displayName={getToolMetadata(peer.tool).displayName}
          errorLabel={errorLabel}
          resetKey={peer}
          renderFallback={content => createPortal(content, host)}
          onFailureChange={failed => setPeerCalls(calls => [...calls, failed])}
        >
          <ThrowToolError message={peer.message} />
        </ToolPartErrorBoundary>
      )}
      <Tagger apply={tagParts} />
    </div>
  );
}

export function ToolPartErrorBoundaryFixture() {
  return <I18nProvider><BoundaryRows /></I18nProvider>;
}
