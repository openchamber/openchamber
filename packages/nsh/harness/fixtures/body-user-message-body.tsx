import { host, View } from "nsh";

import type { Part } from "@/lib/opencode/model";
import type { TimeFormatPreference } from "@/stores/useUIStore";
import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale, t } from "../../src/lib/i18n";
import { dateToLocaleString } from "../../src/lib/i18n/intl";
import { formatTimeForPreference } from "../../src/lib/timeFormat";
import { UserMessageBody } from "../../src/ui/body-user-message-body";
import {
  userMessageBodyStates,
  userMessageCollapsedPartIds,
  userMessageContexts,
  userMessageExtraAction,
  userMessageLeadReturn,
  userMessageHandlers,
  userMessageProps,
  type UserMessageBodyState,
} from "../../src/ui/body-user-message-body.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

const formatTimestamp = (timestamp: number, preference: TimeFormatPreference) => {
  const date = new Date(timestamp);
  const month = dateToLocaleString(date, currentIntlLocale(), { month: "short" });
  return `${month} ${date.getDate()}, ${date.getFullYear()}, ${formatTimeForPreference(date, preference)}`;
};

const readContextPart = (part: Part) => userMessageContexts.get(part.id) ?? null;
const contextPartsPastCollapse = (parts: Part[]) => new Set(parts.filter((part) => userMessageCollapsedPartIds.has(part.id)));
const attachmentBasename = (value: string) => value.split("/").pop() ?? value;

const leadReturnText = () => t("chat.message.context.leadReturn", {
  duration: t("common.relative.hoursAgoCompact", { count: Math.round(userMessageLeadReturn.awayMinutes / 60) }),
  count: userMessageLeadReturn.turns,
});

function StateFrame(props: { state: UserMessageBodyState }) {
  const { id, width, direction, options } = props.state;
  const base = userMessageProps(options);
  const handlers = new Set(userMessageHandlers(options));
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <UserMessageBody
        {...base}
        testID={id}
        chatSurfaceMode={options.surface}
        onShowPopup={({ title }) => probe(`${id}:popup:${title}`)()}
        onCopyMessage={handlers.has("copy") ? probe(`${id}:copy`) : undefined}
        onSaveAsSnippet={handlers.has("snippet") ? probe(`${id}:snippet`) : undefined}
        onSelectMessages={handlers.has("select") ? probe(`${id}:select`) : undefined}
        onToggleContextPin={handlers.has("pin") ? probe(`${id}:pin`) : undefined}
        onFork={handlers.has("fork") ? probe(`${id}:fork`) : undefined}
        onRevert={handlers.has("revert") ? probe(`${id}:revert`) : undefined}
        extraActions={options.extra ? [{ ...userMessageExtraAction, icon: <Icon name="file-copy" class="h-4 w-4" />, onSelect: probe(`${id}:extra`) }] : undefined}
        readContextPart={readContextPart}
        contextPartsPastCollapse={contextPartsPastCollapse}
        contextPartClipsWhenCollapsed={() => false}
        leadReturnText={options.leadReturn ? leadReturnText() : null}
        attachmentBasename={attachmentBasename}
        formatTimestampForDisplay={formatTimestamp}
        onRowExpand={probe(`${id}:row-expand`)}
        promptOriginProps={{ openSessionLink: (sessionId) => probe(`${id}:open-origin:${sessionId}`)() }}
      />
    </View>
  );
}

export function BodyUserMessageBodyFixture() {
  useUIStore.setState({ collapsibleUserMessages: true, timeFormatPreference: "24h", userMessageRenderingMode: "plain" });
  const only = userMessageBodyStates.find(({ id }) => id === host.params.state);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {(only ? [only] : userMessageBodyStates).map((state) => <StateFrame state={state} />)}
    </View>
  );
}
