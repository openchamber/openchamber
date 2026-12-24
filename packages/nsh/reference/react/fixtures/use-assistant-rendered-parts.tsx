import { useLayoutEffect, useRef, useState } from "react";

import { useAssistantRenderedParts } from "@/components/chat/message/body/useAssistantRenderedParts";
import { MessageSliceContext } from "@/components/chat/message/messageSliceContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { sessionNoticePart, sessionReportPart } from "@/lib/opencode/session-notices";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useMessageSelectionStore } from "@/stores/useMessageSelectionStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { assistantMessageId, assistantPartSamples, assistantSessionId, grouping, notice, noticeMessage, parts, reportMessage } from "../../../src/ui/use-assistant-rendered-parts.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const apis = createWebAPIs();
const referenceParts = parts.map((part) => {
  if (part.id === `notice:${noticeMessage.id}`) return sessionNoticePart(noticeMessage, notice, assistantMessageId, "after");
  if (part.id === `report:${reportMessage.id}`) return sessionReportPart(reportMessage, assistantMessageId, "after");
  return part;
});
type SampleState = (typeof assistantPartSamples)[number];

function Sample({ sample, reasoning }: { sample: SampleState; reasoning: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const { id, streaming } = sample;
  const rendered = useAssistantRenderedParts({
    messageTextContentRef: ref, messageId: assistantMessageId, sessionId: assistantSessionId, visibleParts: referenceParts,
    messageActionButtons: <button type="button" data-testid={`${id}-copy`}>Copy answer</button>,
    answerSelectionKey: "answer:fixture-turn", effectiveStreamPhase: streaming ? "streaming" : "completed",
    turnGroupingContext: grouping, showReasoningTraces: reasoning, expandedTools: expanded,
    onToggleTool: (part) => setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(part)) next.delete(part);
      else next.add(part);
      return next;
    }),
    onShowPopup: () => undefined, isMobile: sample.dir === "rtl", alwaysShowMessageActions: true,
    shouldShowStandaloneMessageActions: true, lastRenderableTextPartIndex: referenceParts.findIndex((part) => part.id === "last"),
  });
  return rendered;
}

function Samples() {
  const { label, t } = useI18n();
  const [reasoning, setReasoning] = useState(true);
  return (
    <TooltipProvider>
      <PortalsInFixture />
      <Tagger apply={(root) => {
        for (const { id } of assistantPartSamples) {
          const frame = root.querySelector(`[data-testid="${id}"]`);
          frame?.querySelector("iframe")?.parentElement?.parentElement?.setAttribute("data-testid", `${id}-page-shown`);
          const buttons = [...frame?.querySelectorAll('[role="button"],button') ?? []];
          buttons.find((button) => button.textContent?.includes("change.ts"))?.setAttribute("data-testid", `${id}-edit-tool-header`);
          buttons.find((button) => button.textContent?.includes("Check the edge"))?.setAttribute("data-testid", `${id}-thought-reasoning`);
          [...frame?.querySelectorAll('[role="checkbox"]') ?? []].find((node) => node.getAttribute("aria-label") === t("chat.messageSelection.selectAnswer"))
            ?.setAttribute("data-testid", `${id}-first-select`);
        }
      }} />
      <div className="flex flex-col items-start gap-3 bg-background py-4 pe-4 ps-12 text-foreground">
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="assistant-reasoning" onClick={() => setReasoning(!reasoning)}>Toggle reasoning</button>
          <button type="button" data-testid="assistant-inline"
            onClick={() => useUIStore.setState((state) => ({ collapsibleThinkingBlocks: !state.collapsibleThinkingBlocks }))}>Toggle inline reasoning</button>
          <button type="button" data-testid="assistant-language" onClick={() => void useI18nStore.getState().setLocale("ar")}>{label("ar")}</button>
          <button type="button" data-testid="assistant-begin-selection"
            onClick={() => useMessageSelectionStore.getState().begin(assistantSessionId, "answer:fixture-turn")}>Select answer</button>
        </div>
        {assistantPartSamples.map((sample) => (
          <div key={sample.id} data-testid={sample.id} dir={sample.dir} style={{ width: sample.width }}>
            <MessageSliceContext.Provider value={sample.slice ?? null}><Sample sample={sample} reasoning={reasoning} /></MessageSliceContext.Provider>
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

export function AssistantRenderedPartsFixture() {
  useLayoutEffect(() => {
    const { currentDirectory } = useDirectoryStore.getState();
    const { collapsibleThinkingBlocks } = useUIStore.getState();
    const { selection } = useMessageSelectionStore.getState();
    useDirectoryStore.setState({ currentDirectory: "/workspace" });
    useUIStore.setState({ collapsibleThinkingBlocks: true });
    return () => {
      useDirectoryStore.setState({ currentDirectory });
      useUIStore.setState({ collapsibleThinkingBlocks });
      useMessageSelectionStore.setState({ selection });
    };
  }, []);
  return <LogoProviders><RuntimeAPIContext.Provider value={apis}><Samples /></RuntimeAPIContext.Provider></LogoProviders>;
}
