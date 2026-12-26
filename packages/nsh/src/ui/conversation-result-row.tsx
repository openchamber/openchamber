import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ConversationResultContext } from "@/components/search/conversationResultContext";
import type { ConversationResult } from "@/hooks/useConversationSearch";
import { matchSegments } from "@/lib/search/matchSegments";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { cx } from "./class-names";
import { conversationContextItems } from "./conversation-context-items";
import { MatchHighlight } from "./match-highlight/match-highlight";
import type { MatchSegment } from "./match-highlight/match-highlight.states";
import { rowTooltip } from "./row-tooltip";

export type SearchMetaItem = {
  key: string;
  text: string;
  dir: "auto" | "ltr";
  icon?: JSX.Element;
  title?: string;
  iconLabel?: string;
  priority?: "keep" | "yield";
};

export type ConversationResultRowProps = {
  result: ConversationResult;
  leading?: JSX.Element;
  age?: string;
  context?: ConversationResultContext;
  contextItems?: readonly SearchMetaItem[];
  excerptSegments?: readonly MatchSegment[];
  selected?: boolean;
  mobile?: boolean;
  trailing?: JSX.Element;
  onOpen: () => void;
  onOpenExcerpt: () => void;
  onShowMoreMatches?: () => void;
  testID?: string;
};

function SearchMetaList(props: { items: readonly SearchMetaItem[]; class?: string; testID?: string }) {
  return () => {
    if (props.items.length === 0) return null;
    return (
      <View testID={props.testID} class={cx("flex-row min-w-0 items-center gap-x-1.5 overflow-hidden whitespace-nowrap", props.class)}>
        {props.items.map((item, index) => (
          <>
            {!item.icon && index > 0 ? (
              <View testID={props.testID ? `${props.testID}-divider-${index}` : undefined} accessibilityElementsHidden class="h-3 w-px shrink-0 bg-edge" />
            ) : null}
            <View
              testID={props.testID ? `${props.testID}-${item.key}` : undefined}
              tooltip={rowTooltip(item.title ?? item.text)}
              class={cx("flex-row min-w-0 items-center gap-1", item.priority === "keep" ? "shrink-0" : item.priority === "yield" ? "shrink-[3]" : "shrink")}
            >
              {item.icon ? (
                <View
                  class="size-3 shrink-0 items-center justify-center text-muted-foreground"
                  role={item.iconLabel ? "image" : undefined}
                  accessibilityLabel={item.iconLabel}
                  accessibilityElementsHidden={item.iconLabel ? undefined : true}
                >
                  {item.icon}
                </View>
              ) : null}
              <Text class="min-w-0 truncate" style={item.dir === "ltr" ? { direction: "ltr" } : undefined}>
                {item.text}
              </Text>
            </View>
          </>
        ))}
      </View>
    );
  };
}

const sameSegments = (previous: readonly MatchSegment[], next: readonly MatchSegment[]) =>
  previous.length === next.length && previous.every(({ text, matched }, index) => text === next[index].text && matched === next[index].matched);

export function ConversationResultRow(props: ConversationResultRowProps) {
  const excerpt = () => props.result.excerpt;
  const titleSegments = memo(() => matchSegments(props.result.title, props.result.titleRanges), sameSegments);
  const excerptSegments = memo(() => props.excerptSegments ?? [{ text: excerpt()?.snippet ?? "", matched: false }], sameSegments);
  const mobile = () => props.mobile === true;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  return (
    <View
      testID={props.testID}
      class={cx(
        "flex-row min-w-0 items-start gap-2 rounded-md px-2 py-1.5",
        props.selected ? "bg-interactive-selection text-interactive-selection-foreground" : "hover:bg-interactive-hover",
      )}
    >
      <View class="min-w-0 flex-1">
        <View
          testID={part("title-action")}
          role="button"
          onPress={() => props.onOpen()}
          class={cx(
            "w-full min-w-0 flex-col overflow-hidden",
            mobile() && (excerpt() ? "min-h-9 justify-end pb-0.5" : "min-h-11 justify-center py-1"),
          )}
        >
          <View class="flex-row w-full min-w-0 items-center gap-1.5">
            {props.leading}
            <Text testID={part("title")} class="min-w-0 flex-1 truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
              <MatchHighlight segments={titleSegments()} />
            </Text>
            <If when={Boolean(props.age)}>
              <Text testID={part("age")} class="shrink-0 text-[12px] leading-[17px] tabular-nums text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
                {props.age}
              </Text>
            </If>
          </View>
          <SearchMetaList
            testID={part("meta")}
            items={props.contextItems ?? (props.context ? conversationContextItems(props.context) : [])}
            class={cx("mt-px text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", mobile() ? "text-[12.5px] leading-[18px]" : "text-[12px] leading-[17px]")}
          />
        </View>
        <If when={Boolean(excerpt())}>
          <View class={cx("flex-row min-w-0 gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", mobile() ? "items-start" : "items-baseline")}>
            <View
              testID={part("excerpt-action")}
              role="button"
              onPress={() => props.onOpenExcerpt()}
              class={cx("min-w-0 flex-1 overflow-hidden hover:text-foreground", mobile() && "min-h-9 flex-col justify-center pb-1.5")}
            >
              <Text class={cx("text-start", mobile() ? "line-clamp-2" : "truncate")}>
                <Text class="pe-1 font-medium">{t("search.omni.result.authorPrefix", { author: t(excerpt()?.role === "user" ? "search.omni.result.byYou" : "search.omni.result.byAgent") })}</Text>
                <MatchHighlight segments={excerptSegments()} />
              </Text>
            </View>
            <If when={props.result.moreMatches > 0 && Boolean(props.onShowMoreMatches)}>
              <View
                testID={part("more-matches")}
                role="button"
                onPress={() => props.onShowMoreMatches?.()}
                accessibilityLabel={t("search.omni.result.moreMatchesAria", { title: props.result.title })}
                class={cx("shrink-0 hover:text-foreground", mobile() && "min-h-9 min-w-9 flex-row items-center justify-center")}
              >
                <Text class="tabular-nums">{t("search.omni.result.moreMatchesCount", { count: props.result.moreMatches })}</Text>
              </View>
            </If>
          </View>
        </If>
      </View>
      {props.trailing}
    </View>
  );
}
