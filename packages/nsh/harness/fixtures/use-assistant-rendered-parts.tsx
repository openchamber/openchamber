import "../../src/host/storage";
import { signal, Text, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { label, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { useAssistantRenderedParts } from "../../src/ui/use-assistant-rendered-parts";
import { assistantMessageId, assistantPartSamples, assistantSessionId, grouping, notice, noticeMessage, parts, reportMessage } from "../../src/ui/use-assistant-rendered-parts.states";
import { probe } from "../probe";

function Sample(props: {
  sample: (typeof assistantPartSamples)[number];
  showReasoning: boolean;
  selected: boolean | null;
  toggleSelection: (sessionId: string, key: string) => void;
}) {
  const { id, width, dir, slice, streaming } = props.sample;
  const expanded = signal<ReadonlySet<string>>(new Set());
  const rows = useAssistantRenderedParts({
    get showReasoningTraces() { return props.showReasoning; },
    get expandedTools() { return expanded(); },
    get answerSelected() { return props.selected; },
    onToggleAnswer: props.toggleSelection,
    testID: id,
    visibleParts: parts,
    messageId: assistantMessageId,
    sessionId: assistantSessionId,
    slice,
    messageActionButtons: (
      <View testID={`${id}-copy`} role="button" accessibilityLabel="Copy answer" onPress={() => probe(`copy:${id}`)()} class="h-6 justify-center">
        <Text>Copy answer</Text>
      </View>
    ),
    answerSelectionKey: "answer:fixture-turn",
    effectiveStreamPhase: streaming ? "streaming" : "completed",
    turnGroupingContext: grouping,
    onToggleTool: (part) => {
      const next = new Set(expanded());
      if (next.has(part)) next.delete(part);
      else next.add(part);
      expanded.set(next);
      probe(`toggle:${id}:${part}:${next.has(part)}`)();
    },
    onShowPopup: () => probe(`popup:${id}`)(),
    isMobile: dir === "rtl",
    alwaysShowMessageActions: true,
    shouldShowStandaloneMessageActions: true,
    lastRenderableTextPartIndex: parts.findIndex((part) => part.id === "last"),
    currentDirectory: "/workspace",
    staticToolDetails: {
      getToolFilePath: ({ id }: { id: string }) => id === "read" ? "/workspace/src/long-file-name.ts" : null,
      getToolShortDescription: ({ id }: { id: string }) => id === "read" ? "src/long-file-name.ts" : null,
      getToolReadOffset: () => undefined,
      getToolSkillMetadata: () => ({}),
      isActivityRunning: () => false,
      resolveSkillFilePath: (value: string) => value,
      openFile: (path: string) => probe(`file:${id}:${path}`)(),
      openImage: (path: string) => probe(`image:${id}:${path}`)(),
    },
    sessionNoticeOf: (part) => part.id === `notice:${noticeMessage.id}`
      ? { notice, line: { mode: "plain", icon: "timer", title: t("chat.waits.timerFired", { minutes: 5 }) } } : undefined,
    sessionReportOf: (part) => part.id === `report:${reportMessage.id}` ? {
      report: reportMessage, wake: { icon: "chat-ai-3", title: t("chat.dispatchedSession.completed", { title: "\u0000" }), name: "Release review", failed: false },
      openSession: () => { probe(`report:${id}:ses_child`)(); },
    } : undefined,
  });
  return <View testID={id} style={{ width, direction: dir }}>{rows}</View>;
}

export function AssistantRenderedPartsFixture() {
  const reasoning = signal(true);
  const selected = signal<boolean | null>(null);
  useUIStore.setState({ collapsibleThinkingBlocks: true });
  return (
    <View testID="fixture" class="items-start gap-3 bg-background py-4 pe-4 ps-12 text-foreground">
      <View class="flex-row flex-wrap gap-2">
        <Button testID="assistant-reasoning" label="Toggle reasoning" onPress={() => reasoning.set(!reasoning())} />
        <Button testID="assistant-inline" label="Toggle inline reasoning"
          onPress={() => useUIStore.setState((state) => ({ collapsibleThinkingBlocks: !state.collapsibleThinkingBlocks }))} />
        <Button testID="assistant-language" label={label("ar")} onPress={() => void showLocale("ar")} />
        <Button testID="assistant-begin-selection" label="Select answer" onPress={() => selected.set(true)} />
      </View>
      {assistantPartSamples.map((sample) => <Sample sample={sample} showReasoning={reasoning()} selected={selected()}
        toggleSelection={(sessionId, key) => { probe(`selection:${sessionId}:${key}`)(); selected.set(!selected()); }} />)}
    </View>
  );
}
