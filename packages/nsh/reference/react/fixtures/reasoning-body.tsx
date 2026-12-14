import { useState } from "react";

import { ReasoningBody, StreamingReasoningBody } from "@/components/chat/message/parts/ReasoningBody";
import { I18nProvider } from "@/lib/i18n";

import { reasoningBodyStates } from "../../../src/ui/reasoning-body.states";
import type { ReasoningBodyState } from "../../../src/ui/reasoning-body.states";
import { Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id } of reasoningBodyStates) {
    const content = root.querySelector(`[id="${id}-content"]`);
    content?.setAttribute("data-testid", id);
    content?.querySelector("[data-message-text-export-source]")?.setAttribute("data-testid", `${id}-text`);
    content?.querySelector("[data-message-actions]")?.setAttribute("data-testid", `${id}-actions`);
  }
}

function State({ state }: { state: ReasoningBodyState }) {
  const [expanded, setExpanded] = useState(state.props.expanded);
  if (state.render === "streaming-body") {
    return (
      <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
        <StreamingReasoningBody
          contentId={`${state.id}-content`}
          blockId={`${state.id}-block`}
          text={state.props.text}
          expanded={expanded}
          streaming={state.props.streaming}
          onToggle={() => setExpanded(!expanded)}
        />
      </div>
    );
  }
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <ReasoningBody
        contentId={`${state.id}-content`}
        blockId={`${state.id}-block`}
        text={state.props.text}
        expanded={expanded}
        streaming={state.props.streaming}
        onToggle={() => setExpanded(!expanded)}
        variant={state.variant}
        maxHeightClassName={state.maxHeightClassName}
        actions={state.props.withActions ? <span data-testid={`${state.id}-copy`}>Copy</span> : undefined}
      />
    </div>
  );
}

export function ReasoningBodyFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {reasoningBodyStates.map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
