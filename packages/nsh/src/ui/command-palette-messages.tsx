import { computed, Text, View } from "nsh";

import type { MessageSearchHit, MessageSearchRole } from "@/lib/messageSearch";
import type { MatchSegment } from "@/lib/search/matchSegments";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import type { CommandListItem } from "./command";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { MatchHighlight } from "./match-highlight/match-highlight";

export type MessageHitItemProps = {
  hit: MessageSearchHit;
  projectLabel: string | null;
  onSelect: (hit: MessageSearchHit) => void;
  snippetSegments?: readonly MatchSegment[];
  testID?: string;
};

const ROLE_ICON = {
  user: "user-3",
  assistant: "chat-ai-3",
} satisfies Record<MessageSearchRole, IconName>;

function formatHitDate(createdAt: number): string {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return "";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new DateTimeFormat(currentIntlLocale(), sameYear
    ? { month: "short", day: "numeric" }
    : { year: "numeric", month: "short", day: "numeric" }).format(date);
}

function messageHitContent(props: MessageHitItemProps) {
  const hit = props.hit;
  const segments = props.snippetSegments ?? [{ text: hit.snippet.replace(/[\uE000\uE001]/g, ""), matched: false }];
  return {
    segments,
    snippet: segments.map(({ text }) => text).join(""),
    title: hit.sessionTitle || t("commandPalette.session.untitled"),
    roleLabel: hit.role === "user" ? t("commandPalette.messages.byYou") : t("commandPalette.messages.byAgent"),
    project: props.projectLabel ? `· ${props.projectLabel}` : null,
    archived: hit.archived ? `· ${t("search.omni.result.archivedTag")}` : null,
    date: `· ${formatHitDate(hit.createdAt)}`,
  };
}

export function messageHitCommandItem(props: MessageHitItemProps) {
  const item: CommandListItem = {
    get id() { return `message:${props.hit.role}:${props.hit.id}`; },
    get label() {
      const { roleLabel, snippet, title, project, archived, date } = messageHitContent(props);
      return [roleLabel, snippet, title, project, archived, date].filter(Boolean).join(" ").trim();
    },
  };
  return {
    item,
    render: () => <MessageHitItem {...props} />,
    select: () => props.onSelect(props.hit),
  };
}

export function MessageHitItem(props: MessageHitItemProps) {
  const content = computed(() => messageHitContent(props));
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View class="min-w-0 flex-1 flex-row items-start gap-2">
      <View testID={id("icon")} class="me-2 mt-0.5 size-4 shrink-0" role="image" accessibilityLabel={content().roleLabel}>
        <Icon name={ROLE_ICON[props.hit.role]} class="text-muted-foreground" />
      </View>
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        {content().snippet ? (
          <Text testID={id("snippet")} class="line-clamp-2 break-words text-foreground">
            <MatchHighlight segments={content().segments} />
          </Text>
        ) : <View class="h-0" />}
        <View class="min-w-0 flex-row items-center gap-1.5 text-[12px] leading-[17px] text-muted-foreground">
          <Text testID={id("title")} class="min-w-0 shrink truncate">{content().title}</Text>
          {content().project ? (
            <Text testID={id("project")} class="max-w-[40%] shrink-0 truncate">{content().project}</Text>
          ) : null}
          {content().archived ? (
            <Text testID={id("archived")} class="shrink-0 whitespace-nowrap">{content().archived}</Text>
          ) : null}
          <Text testID={id("date")} class="shrink-0 whitespace-nowrap">{content().date}</Text>
        </View>
      </View>
    </View>
  );
}
