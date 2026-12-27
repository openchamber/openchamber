import { Text, View } from "nsh";
import type { IconName as ReactIconName } from "@/components/icon/icons";
import { getReasoningSummary } from "@/components/chat/message/parts/reasoningPresentation";
import type { SessionNoticeLine } from "@/components/chat/message/sessionNoticePresentation";
import { readDispatchedSessionResult } from "@/lib/opencode/dispatched-session";
import type { Message } from "@/lib/opencode/model";
import type { SessionNotice } from "@/lib/opencode/session-notices";
import { readWorkflowReport } from "@/lib/workflows/report";

import { openUrl } from "../host/open-url";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { ReasoningTimelineBlock } from "./reasoning-part";
import { rowTooltip } from "./row-tooltip";
import { META_TEXT, toolRowText } from "./tool-row-text";
import { t } from "../lib/i18n";

const LINE = "flex-row w-full min-w-0 items-center gap-1.5 py-1.5 sm:py-1 ps-px pe-2";
const NAME_SLOT = "\u0000";

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const iconExists = (icon: ReactIconName): icon is IconName => Object.hasOwn(icons, icon);

function iconTint(iconClass: string | undefined) {
  if (iconClass === "text-[var(--status-error)]") return "text-status-error";
  if (iconClass === "text-[var(--status-warning)]") return "text-status-warning";
  return iconClass;
}

function NoticeIcon(props: { icon: ReactIconName; iconClass?: string; testID?: string }) {
  return () => iconExists(props.icon) ? (
    <Icon testID={props.testID} name={props.icon} class={cx("size-3.5 text-tools-icon", iconTint(props.iconClass))} />
  ) : null;
}

export type SessionNoticeBlockProps = {
  notice: SessionNotice;
  blockId: string;
  line?: SessionNoticeLine;
  openChatLink?: (url: string) => void;
  openExternal?: (url: string) => void;
  testID?: string;
};

export function SessionNoticeBlock(props: SessionNoticeBlockProps) {
  return () => {
    const line = props.line;
    const id = props.testID;
    if (!line) return null;
    if (line.mode === "plain") {
      return (
        <View testID={id} class={LINE}>
          <NoticeIcon testID={part(id, "icon")} icon={line.icon} iconClass={line.iconClass} />
          <Text class={cx(toolRowText(), "text-tools-description min-w-0 truncate")} tooltip={rowTooltip(line.title)}>{line.title}</Text>
        </View>
      );
    }
    if (line.mode === "link") {
      return (
        <View
          testID={id}
          role="link"
          class={cx(LINE, "group/notice rounded-xl text-start")}
          onPress={({ modifiers }) => {
            const modified = modifiers.platform || modifiers.control || modifiers.shift;
            const open = modified ? props.openExternal : props.openChatLink;
            if (open) open(line.url);
            else if (/^https?:\/\//i.test(line.url)) void openUrl(line.url);
          }}
        >
          <NoticeIcon testID={part(id, "icon")} icon={line.icon} iconClass={line.iconClass} />
          <Text class={cx(toolRowText(), "text-tools-description shrink-0 font-normal group-hover/notice:underline group-focus-visible/notice:underline")}>{line.title}</Text>
          <Text class={cx(toolRowText(), "text-tools-description min-w-0 truncate")} tooltip={rowTooltip(line.description)}>{line.description}</Text>
        </View>
      );
    }
    if (!iconExists(line.icon)) return null;
    return (
      <ReasoningTimelineBlock
        testID={id}
        text={line.text}
        blockId={props.blockId}
        summaryOf={getReasoningSummary}
        presentation={{
          icon: line.icon,
          iconClassName: iconTint(line.iconClass),
          title: line.title,
          truncateTitle: line.group === "page",
          expandLabel: t("chat.sessionNotice.showDetails"),
          collapseLabel: t("chat.sessionNotice.hideDetails"),
          markdownVariant: "assistant",
          maxHeightClassName: "max-h-[60vh]",
        }}
      />
    );
  };
}

export type SessionReportWake = {
  icon: IconName;
  title: string;
  name: string;
  failed: boolean;
};

export type SessionReportBlockProps = {
  report: Message;
  blockId: string;
  wake?: SessionReportWake;
  openSession?: (id: string, directory: null) => void | Promise<void>;
  testID?: string;
};

export function SessionReportBlock(props: SessionReportBlockProps) {
  return () => {
    const report = props.report;
    const wake = props.wake;
    const dispatched = readDispatchedSessionResult(report);
    const workflow = readWorkflowReport(report);
    if (!wake || (!dispatched && !workflow)) return null;
    const [before, after] = wake.title.split(NAME_SLOT);
    const title = after === undefined
      ? wake.title
      : <Text>{before}<Text class="text-tools-title">{`\u2068${wake.name}\u2069`}</Text>{after}</Text>;
    const sessionId = dispatched?.sessionID;
    return (
      <ReasoningTimelineBlock
        testID={props.testID}
        text={dispatched?.output ?? workflow?.output ?? ""}
        blockId={props.blockId}
        summaryOf={getReasoningSummary}
        actions={sessionId ? (
          <View
            testID={part(props.testID, "open")}
            role="button"
            onPress={() => void props.openSession?.(sessionId, null)}
            class="h-6 max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1.5 whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground"
          >
            <Icon name="external-link" class="size-3.5" />
            <Text class={META_TEXT}>{t("chat.dispatchedSession.open")}</Text>
          </View>
        ) : undefined}
        presentation={{
          icon: wake.icon,
          iconClassName: wake.failed ? "text-status-error" : undefined,
          title,
          expandLabel: t(dispatched ? "chat.dispatchedSession.showAnswer" : "chat.workflow.report.show"),
          collapseLabel: t(dispatched ? "chat.dispatchedSession.hideAnswer" : "chat.workflow.report.hide"),
          markdownVariant: "assistant",
          maxHeightClassName: "max-h-[60vh]",
        }}
      />
    );
  };
}
