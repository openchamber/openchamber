import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ConversationResultContext } from "@/components/search/conversationResultContext";
import type { ConversationResult } from "@/hooks/useConversationSearch";
import { matchSegments } from "@/lib/search/matchSegments";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { MatchHighlight } from "./match-highlight/match-highlight";
import type { MatchSegment } from "./match-highlight/match-highlight.states";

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
              tooltip={item.title ?? item.text}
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

export function ConversationResultRow(props: ConversationResultRowProps) {
  return () => {
    const { result, age, selected = false, mobile = false } = props;
    const authorKey = result.excerpt?.role === "user" ? "search.omni.result.byYou" : "search.omni.result.byAgent";
    const excerpt = result.excerpt;
    const id = props.testID;
    return (
      <View
        testID={id}
        class={cx(
          "flex-row min-w-0 items-start gap-2 rounded-md px-2 py-1.5",
          selected ? "bg-interactive-selection text-interactive-selection-foreground" : "hover:bg-interactive-hover",
        )}
      >
        <View class="min-w-0 flex-1">
          <View
            testID={id ? `${id}-title-action` : undefined}
            role="button"
            onPress={() => props.onOpen()}
            class={cx(
              "w-full min-w-0 flex-col overflow-hidden",
              mobile && (excerpt ? "min-h-9 justify-end pb-0.5" : "min-h-11 justify-center py-1"),
            )}
          >
            <View class="flex-row w-full min-w-0 items-center gap-1.5">
              {props.leading}
              <Text testID={id ? `${id}-title` : undefined} class="min-w-0 flex-1 truncate text-start text-[13.5px] leading-[20px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px]">
                <MatchHighlight segments={matchSegments(result.title, result.titleRanges)} />
              </Text>
              {age ? (
                <Text testID={id ? `${id}-age` : undefined} class="shrink-0 text-[12px] leading-[17px] tabular-nums text-muted-foreground pointer-coarse:text-[16px] pointer-coarse:leading-[23px]">
                  {age}
                </Text>
              ) : null}
            </View>
            <SearchMetaList
              testID={id ? `${id}-meta` : undefined}
              items={props.contextItems ?? []}
              class={cx("mt-px text-muted-foreground pointer-coarse:text-[16px] pointer-coarse:leading-[23px]", mobile ? "text-[12.5px] leading-[18px]" : "text-[12px] leading-[17px]")}
            />
          </View>
          {excerpt ? (
            <View class={cx("flex-row min-w-0 gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground pointer-coarse:text-[16px] pointer-coarse:leading-[23px]", mobile ? "items-start" : "items-baseline")}>
              <View
                testID={id ? `${id}-excerpt-action` : undefined}
                role="button"
                onPress={() => props.onOpenExcerpt()}
                class={cx("min-w-0 flex-1 overflow-hidden hover:text-foreground", mobile && "min-h-9 flex-col justify-center pb-1.5")}
              >
                <Text class={cx("text-start", mobile ? "line-clamp-2" : "truncate")}>
                  <Text class="pe-1 font-medium">{t("search.omni.result.authorPrefix", { author: t(authorKey) })}</Text>
                  <MatchHighlight segments={props.excerptSegments ?? [{ text: excerpt.snippet, matched: false }]} />
                </Text>
              </View>
              {result.moreMatches > 0 && props.onShowMoreMatches ? (
                <View
                  testID={id ? `${id}-more-matches` : undefined}
                  role="button"
                  onPress={() => props.onShowMoreMatches?.()}
                  accessibilityLabel={t("search.omni.result.moreMatchesAria", { title: result.title })}
                  class={cx("shrink-0 hover:text-foreground", mobile && "min-h-9 min-w-9 flex-row items-center justify-center")}
                >
                  <Text class="tabular-nums">{t("search.omni.result.moreMatchesCount", { count: result.moreMatches })}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        {props.trailing}
      </View>
    );
  };
}
