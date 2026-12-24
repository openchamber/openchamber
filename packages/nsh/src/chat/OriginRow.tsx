import { computed } from "nsh";

import { getReasoningSummary } from "@/components/chat/message/parts/reasoningPresentation";
import { NAME_SLOT } from "@/components/chat/message/wake";

import { t } from "../lib/i18n";
import { ReasoningTimelineBlock } from "../ui/reasoning-part";
import { OpenSession, reportTitle } from "./NoticeRow";
import { useOriginTitle } from "./origin-title";
import type { Row } from "./rows";

export function OriginRow(props: {
  row: () => Extract<Row, { kind: "origin" }>;
  text: () => string;
  openSession: (sessionId: string) => void;
  onExpand: () => void;
}) {
  const liveTitle = useOriginTitle(() => props.row().origin);
  const name = computed(() => liveTitle() || props.row().origin.title || "");
  const text = computed(() => props.text());
  const title = () => (name() ? t("chat.message.userText.promptedBy", { title: NAME_SLOT }) : t("chat.message.userText.promptedByUnknown"));
  return (
    <Each of={[props.row().messageId]} key={(id) => id}>
      {(id) => (
        <ReasoningTimelineBlock
          testID={`transcript-origin-${id()}`}
          text={text()}
          blockId={id()}
          summaryOf={getReasoningSummary}
          onRowExpand={props.onExpand}
          actions={<OpenSession testID={`transcript-origin-${id()}-open`} onPress={() => props.openSession(props.row().origin.sessionID)} />}
          presentation={{
            markdownVariant: "assistant",
            maxHeightClassName: "max-h-[60vh]",
            icon: "chat-ai-3",
            title: reportTitle({ title: title(), name: name() }),
            truncateTitle: "always",
            expandLabel: t("chat.sessionNotice.showDetails"),
            collapseLabel: t("chat.sessionNotice.hideDetails"),
          }}
        />
      )}
    </Each>
  );
}
