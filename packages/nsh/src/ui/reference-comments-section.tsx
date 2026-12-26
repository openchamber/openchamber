import { computed, signal, Text, View } from "nsh";

import type { CachedValue } from "@/components/references/referenceCache";
import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";
import { countReferenceTimeline, filterReferenceTimeline, newestFirstTimeline } from "@/components/references/referenceTimeline";
import type { ReferenceActivityFilter, ReferenceCommentItem, ReferenceTimelineEntry } from "@/components/references/referenceTimeline";

import { oneLine } from "../lib/one-line";
import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { ReferenceComments } from "./reference-comments";
import type { ReferenceThreadActions, ScopedCommentActions } from "./reference-comments";
import { rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip";

export type CommentAttachments = {
  onAttach: (comment: ReferenceCommentItem) => void;
  onAttachAll: (comments: ReferenceCommentItem[]) => void;
};

export type ReferenceCommentsSectionProps = {
  state: CachedValue<ReferenceTimelineEntry[]>;
  total: number | null;
  activity?: boolean;
  now: number;
  attachments?: CommentAttachments;
  threadActions?: ReferenceThreadActions;
  commentActions?: ScopedCommentActions;
  newestFirst?: boolean;
  threadsUnavailable?: boolean;
  testID?: string;
};

const ACTIVITY_FILTER_OPTIONS = [
  { value: "all", labelKey: "references.picker.preview.activityFilter.all" },
  { value: "comments", labelKey: "references.picker.preview.activityFilter.comments" },
  { value: "unresolved", labelKey: "references.picker.preview.activityFilter.unresolved" },
  { value: "resolved", labelKey: "references.picker.preview.activityFilter.resolved" },
] as const satisfies readonly { value: ReferenceActivityFilter; labelKey: string }[];

const EMPTY_ENTRIES: ReferenceTimelineEntry[] = [];

const EMPTY_FILTER_KEYS = {
  comments: "references.picker.preview.activityFilter.emptyComments",
  unresolved: "references.picker.preview.activityFilter.emptyUnresolved",
  resolved: "references.picker.preview.activityFilter.emptyResolved",
} as const;

const isActivityFilter = (value: string): value is ReferenceActivityFilter =>
  value === "all" || value === "comments" || value === "unresolved" || value === "resolved";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export function ReferenceCommentsSection(props: ReferenceCommentsSectionProps) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const activeFilter = signal<ReferenceActivityFilter>("all");
  const activity = () => props.activity === true;
  const threadsUnavailable = () => props.threadsUnavailable === true;
  const effectiveFilter = (): ReferenceActivityFilter => (activity() && !threadsUnavailable() ? activeFilter() : "all");
  const allEntries = computed(() => (props.state.status === "ready" ? props.state.value : EMPTY_ENTRIES));
  const counts = computed(() => countReferenceTimeline(allEntries()));
  const visibleEntries = computed(() => (activity() ? filterReferenceTimeline(allEntries(), effectiveFilter()) : allEntries()));
  const visibleComments = computed(() => visibleEntries().flatMap((entry) => (entry.kind === "comment" ? [entry, ...(entry.thread?.replies ?? [])] : [])));
  const shownEntries = computed(() => (props.newestFirst ? newestFirstTimeline(visibleEntries()) : visibleEntries()));

  const activeOption = () => ACTIVITY_FILTER_OPTIONS.find((option) => option.value === effectiveFilter()) ?? ACTIVITY_FILTER_OPTIONS[0];
  const triggerLabel = () => {
    const filter = effectiveFilter();
    const label = t(activeOption().labelKey);
    return filter === "all" ? label : `${label} · ${counts()[filter]}`;
  };
  const showFilter = computed(() => activity() && props.state.status === "ready" && allEntries().length > 0 && !threadsUnavailable());
  const showLatest = computed(() => props.state.status === "ready" && props.total !== null && props.total > counts().comments);
  const showAttachAll = computed(() => props.attachments !== undefined && props.state.status === "ready" && visibleComments().length > 0);
  const shownBody = computed(() => {
    if (props.state.status === "error") return "error";
    if (props.state.status !== "ready") return "pending";
    if (allEntries().length === 0 && !threadsUnavailable()) return "empty";
    return visibleEntries().length === 0 && effectiveFilter() !== "all" ? "empty-filter" : "entries";
  });
  const optionLabel = (value: ReferenceActivityFilter, labelKey: (typeof ACTIVITY_FILTER_OPTIONS)[number]["labelKey"]) =>
    (value === "all" ? t(labelKey) : `${t(labelKey)} ${counts()[value]}`);

  const body = () => {
    const shown = shownBody();
    if (shown === "error") {
      return (
        <Text testID={testID("error")} class={`text-status-error-text ${META}`}>
          {t("references.picker.error.load", { error: props.state.status === "error" ? oneLine(props.state.error) : "" })}
        </Text>
      );
    }
    if (shown === "pending") {
      return (
        <View testID={testID("pending")} class="flex-row items-center text-muted-foreground">
          <Icon name="loader-4" class="size-3.5 animate-spin" />
        </View>
      );
    }
    if (shown === "empty") {
      return <Text testID={testID("empty")} class={`text-muted-foreground ${META}`}>{t("references.picker.preview.commentsEmpty")}</Text>;
    }
    if (shown === "empty-filter") {
      const filter = effectiveFilter();
      return filter === "all" ? null : <Text testID={testID("empty-filter")} class={`text-muted-foreground ${META}`}>{t(EMPTY_FILTER_KEYS[filter])}</Text>;
    }
    return (
      <ReferenceComments
        entries={shownEntries()}
        now={props.now}
        onAttachComment={props.attachments?.onAttach}
        threadActions={props.threadActions}
        commentActions={props.commentActions}
      />
    );
  };

  return (
    <View testID={props.testID} class="flex-col gap-3 border-t border-oc-edge pt-4">
      <View role="header" class="flex-row flex-wrap items-center gap-2">
        <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">
          {t(activity() ? "references.picker.preview.activity" : "references.picker.preview.comments")}
        </Text>
        {showFilter() ? (
          <DropdownMenu
            testID={testID("filter-menu")}
            align="start"
            contentClass="w-48"
            trigger={(
              <DropdownTrigger
                testID={testID("filter")}
                class="min-w-0 max-w-[224px] font-normal"
                accessibilityLabel={`${t("references.picker.preview.activityFilter.label")}: ${triggerLabel()}`}
              >
                <Text class="min-w-0 truncate">{triggerLabel()}</Text>
              </DropdownTrigger>
            )}
          >
            <DropdownMenuRadioGroup
              value={effectiveFilter()}
              onValueChange={(value) => {
                if (isActivityFilter(value)) activeFilter.set(value);
              }}
            >
              {ACTIVITY_FILTER_OPTIONS.map((option) => (
                <DropdownMenuRadioItem testID={testID(`filter-${option.value}`)} value={option.value} label={optionLabel(option.value, option.labelKey)} />
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenu>
        ) : null}
        {showLatest() ? (
          <Text class={cx(META, "font-normal", REFERENCE_META_TEXT)}>
            {t("references.picker.preview.commentsLatest", { shown: counts().comments, total: props.total ?? 0 })}
          </Text>
        ) : null}
        {showAttachAll() ? (
          <TooltipView
            testID={testID("attach-all")}
            role="button"
            onPress={() => props.attachments?.onAttachAll(visibleComments())}
            tooltip={rowTooltip(t("contextTooltips.tracker.attachAllComments"))}
            class={cx("ms-auto max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1 hover:text-foreground", META, REFERENCE_META_TEXT)}
          >
            <Icon name="attachment-2" class="size-3.5" />
            <Text>{t("gitView.pr.comments.addAll")}</Text>
          </TooltipView>
        ) : null}
      </View>
      {threadsUnavailable() ? <Text testID={testID("threads-unavailable")} class={`text-muted-foreground ${META}`}>{t("review.threadsUnavailable")}</Text> : null}
      {body()}
    </View>
  );
}
