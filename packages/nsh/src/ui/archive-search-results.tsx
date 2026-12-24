import { computed, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ConversationResult } from "@/hooks/useConversationSearch";

import { t } from "../lib/i18n";
import type { ArchiveConversationSearch, ArchiveMessageMatches } from "./archive-view";
import { Button } from "./button";
import { cx } from "./class-names";
import { ConversationResultRow } from "./conversation-result-row";
import { Icon } from "./icon";
import { MatchHighlight } from "./match-highlight/match-highlight";
import { Tooltip } from "./tooltip";
import { typography } from "./typography";

function ExpandedArchiveMatches(props: { matches: ArchiveMessageMatches; excerptId: string | undefined; testID: (id: string) => string | undefined; onOpen: (id: string) => void }) {
  const matches = props.matches;
  const status = () => {
    if (matches.status === "loading") return t("search.omni.status.searching");
    if (matches.status === "error" || matches.pageError) return t("search.omni.status.error");
    if (matches.status === "unavailable") return t("search.omni.status.unsupported");
    if (matches.status === "too-short") return t("search.omni.status.tooShort");
    return null;
  };
  return (
    <View accessibilityLiveRegion="polite" class="ms-3 gap-0.5">
      {matches.hits.filter((hit) => hit.id !== props.excerptId).map((hit) => (
        <View testID={props.testID(hit.id)} role="button" class={cx("w-full text-muted-foreground hover:text-foreground", typography("micro"))} onPress={() => props.onOpen(hit.id)}>
          <Text class="truncate text-start"><MatchHighlight segments={hit.segments} /></Text>
        </View>
      ))}
      {status() ? <Text class={cx("text-muted-foreground", typography("micro"))}>{status()}</Text> : null}
      {matches.status === "ready" && matches.hasMore ? (
        <View
          role="button"
          disabled={matches.loadingMore}
          onPress={() => matches.loadMore()}
          class={cx("text-muted-foreground hover:text-foreground", typography("micro"))}
        >
          <Text>{t("search.omni.result.loadMore")}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function ArchiveSearchResults(props: {
  search: ArchiveConversationSearch;
  visibleCount: number;
  mobile: boolean;
  expanded: ReadonlySet<string>;
  onExpand: (sessionId: string) => void;
  restorable: (result: ConversationResult) => boolean;
  onRestore: (sessionId: string) => void;
  onOpen: (sessionId: string, messageId: string | null) => void;
  part: (name: string) => string | undefined;
}): JSX.Element {
  const restoreLabel = (title: string) => t("sessions.archivePage.restoreSessionAria", { title });
  return (
    <Each of={props.search.results.slice(0, props.visibleCount)} key={(result) => result.sessionId}>
      {(result) => {
        const id = result().sessionId;
        const expandable = () => props.search.expandedMatches !== undefined && result().moreMatches > 0;
        const readMatches = computed(() => (props.expanded.has(id) ? props.search.expandedMatches : undefined));
        const matches = () => {
          const read = readMatches();
          return read ? (
            <ExpandedArchiveMatches matches={read(id)} excerptId={result().excerpt?.messageId} testID={(hit) => props.part(`match-${hit}`)} onOpen={(messageId) => props.onOpen(id, messageId)} />
          ) : null;
        };
        return (
          <View testID={props.part(`result-${id}`)}>
            <ConversationResultRow
              testID={props.part(`hit-${id}`)}
              result={result()}
              context={props.search.context(result(), props.mobile)}
              excerptSegments={props.search.excerptSegments?.(result(), props.mobile)}
              mobile={props.mobile}
              onOpen={() => props.onOpen(id, null)}
              onOpenExcerpt={() => {
                const excerpt = result().excerpt;
                if (excerpt) props.onOpen(id, excerpt.messageId);
              }}
              onShowMoreMatches={expandable() ? () => props.onExpand(id) : undefined}
              trailing={
                props.restorable(result()) ? (
                  <Tooltip content={restoreLabel(result().title)}>
                    <Button
                      testID={props.part(`restore-${id}`)}
                      variant="ghost"
                      size={props.mobile ? "lg" : "xs"}
                      class={props.mobile ? "min-h-11 min-w-11" : undefined}
                      accessibilityLabel={restoreLabel(result().title)}
                      onPress={() => props.onRestore(id)}
                    >
                      <Icon name="inbox-unarchive" class="size-3.5" />
                    </Button>
                  </Tooltip>
                ) : null
              }
            />
            {matches()}
          </View>
        );
      }}
    </Each>
  );
}
