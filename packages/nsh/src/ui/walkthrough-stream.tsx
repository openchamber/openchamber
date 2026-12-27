import { cleanup, computed, effect, Image, signal, Text, untracked, View } from "nsh";
import type { Bounds, JSX, ScrollEvent, ViewRef } from "nsh";

import { stopElementId } from "@/components/views/walkthrough/stopElementId";
import type { DiffFindWordRequest, PierreDiffViewerHandle } from "@/components/views/PierreDiffViewer";
import type { WalkthroughFindRevealRequest } from "@/components/views/walkthrough/useWalkthroughFind";
import { fileDiffFromPatch } from "@/lib/diff/patchFileDiff";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { groupHunksByFile, hasReadableName, mergeRunPatch, walkthroughFileIdentity } from "@/lib/walkthrough/model";
import type { WalkthroughStopView, WalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughHunk } from "@/lib/walkthrough/types";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { diffDraftFileKey } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { ChangeReviewContext } from "./change-review";
import { ChangedPathLabel } from "./changed-path-label";
import { cx } from "./class-names";
import { FileReviewedButton } from "./file-reviewed-button";
import { FileTypeIcon } from "./file-type-icon";
import { icons } from "./icons";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";
import { useWholeFileComment } from "./use-whole-file-comment";
import { WalkthroughFileKeyContext } from "./walkthrough-comment-file";
import { WalkthroughHunkRun } from "./walkthrough-hunk-run";
import { WholeFileCommentButton } from "./whole-file-comment-button";

export interface WalkthroughStreamProps {
  view: WalkthroughView;
  activeStopId: string | null;
  scrollToStopId: string | null;
  onActiveStopChange: (stopId: string) => void;
  onScrollHandled: () => void;
  renderSideBySide: boolean;
  wrapLines: boolean;
  commentOrigin?: DiffCommentOrigin;
  commentDirectory?: string;
  changeRequestReview?: ChangeRequestReview | null;
  summary?: string;
  revealRequest?: WalkthroughFindRevealRequest | null;
  reviewedPaths?: ReadonlySet<string>;
  unreviewedOnly?: boolean;
  allFilesReviewed?: boolean;
  onToggleFileReviewed?: (path: string) => void;
  collapsedStopIds?: ReadonlySet<string>;
  onToggleStopCollapsed?: (stopId: string) => void;
  onExpandStop?: (stopId: string) => void;
  registerFindViewerRef?: (runKey: string, handle: PierreDiffViewerHandle | null) => void;
  onFindWordRequest?: (runKey: string, request: DiffFindWordRequest) => void;
  testID?: string;
}

const UNCOVERED_STOP_ID = "__uncovered__";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const BADGE = "text-[12px] leading-[12px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[16px]";
const HINT = "text-[12px] leading-[15px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[20px]";
const EMPTY_STOPS: ReadonlySet<string> = new Set();
const EMPTY_OVERRIDES: ReadonlyMap<string, { path: string; expanded: boolean }> = new Map();
const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;

function Chevron(props: { expanded: boolean }) {
  return <Image src={icons[props.expanded ? "arrow-down-s" : "arrow-right-s"]} class="size-4 shrink-0 tint-current" accessibilityElementsHidden />;
}

const OBSERVATION = {
  decision: ["walkthrough.observation.decision", "walkthrough.observation.decisionHint"],
  cost: ["walkthrough.observation.cost", "walkthrough.observation.costHint"],
  limitation: ["walkthrough.observation.limitation", "walkthrough.observation.limitationHint"],
  asymmetry: ["walkthrough.observation.asymmetry", "walkthrough.observation.asymmetryHint"],
  unproven: ["walkthrough.observation.unproven", "walkthrough.observation.unprovenHint"],
} as const;

function StopHeader(props: {
  stopView: WalkthroughStopView;
  collapsed: boolean;
  fileCount: number;
  reviewedCount: number;
  toggle: () => void;
  testID?: string;
}) {
  const stop = () => props.stopView.stop;
  const allReviewed = () => props.fileCount > 0 && props.reviewedCount === props.fileCount;
  return (
    <View class={cx("flex-col gap-2 px-4 pt-4", props.collapsed ? "pb-4" : "pb-3")}>
      <View class="flex-row items-center gap-2">
        <View
          testID={part(props.testID, "toggle")}
          role="button"
          accessibilityState={{ expanded: !props.collapsed }}
          accessibilityLabel={t(props.collapsed ? "walkthrough.stop.expandAria" : "walkthrough.stop.collapseAria", { title: stop().title })}
          class="group min-w-0 flex-1 flex-row items-center gap-2 rounded text-start text-foreground"
          onPress={props.toggle}
        >
          <View class="size-5 shrink-0 items-center justify-center text-muted-foreground group-hover:text-foreground">
            <Chevron expanded={!props.collapsed} />
          </View>
          <View class={cx("h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5", MICRO, allReviewed() ? "bg-status-success/15 text-status-success" : "bg-tile-inset text-muted-foreground")}>
            {allReviewed() ? <Image src={icons.check} class="size-3 tint-current" accessibilityElementsHidden /> : <Text>{String(props.stopView.position)}</Text>}
          </View>
          <Text role="header" accessibilityLevel={3} class={cx("min-w-0 truncate text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold", allReviewed() ? "text-muted-foreground" : "text-foreground")}>{stop().title}</Text>
        </View>
        {stop().importance !== "normal" ? (
          <Tooltip
            triggerTestID={part(props.testID, "importance")}
            triggerClass={cx("h-5 shrink-0 justify-center rounded bg-tile-inset px-1.5 whitespace-nowrap", BADGE, stop().importance === "critical" ? "font-medium text-foreground" : "text-muted-foreground")}
            class="max-w-64"
            content={<Text class={HINT}>{t(stop().importance === "critical" ? "walkthrough.importance.criticalHint" : "walkthrough.importance.contextHint")}</Text>}
          >
            <Text>{t(stop().importance === "critical" ? "walkthrough.importance.critical" : "walkthrough.importance.context")}</Text>
          </Tooltip>
        ) : null}
        {props.fileCount > 0 && (props.collapsed || props.reviewedCount > 0) ? (
          <View testID={part(props.testID, "count")} class={cx("shrink-0 flex-row items-center gap-1 text-muted-foreground", MICRO)}>
            <Image src={icons[props.reviewedCount > 0 ? "checkbox-circle" : "file-text"]} class={cx("size-3 shrink-0 tint-current", props.reviewedCount > 0 && "text-status-success")} accessibilityElementsHidden />
            <Text>{props.reviewedCount > 0 ? `${props.reviewedCount}/${props.fileCount}` : String(props.fileCount)}</Text>
          </View>
        ) : null}
      </View>
      {props.collapsed ? null : (
        <>
          <Text testID={part(props.testID, "prose")} class={cx(LABEL, "text-muted-foreground")}>{stop().prose}</Text>
          {stop().observations?.length ? (
            <View role="list" class="flex-col gap-1.5 rounded-lg bg-oc-tile px-3 py-2">
              {stop().observations?.map((observation, index) => (
                <View web={{ element: "li" }} testID={part(props.testID, `observation-${index}`)} class="flex-row items-start gap-1.5">
                  <Tooltip
                    triggerTestID={part(props.testID, `observation-${index}-hint`)}
                    triggerClass={cx("h-5 shrink-0 justify-center rounded bg-tile-inset px-1.5 whitespace-nowrap text-muted-foreground", BADGE)}
                    class="max-w-64"
                    content={<Text class={HINT}>{t(OBSERVATION[observation.kind][1])}</Text>}
                  >
                    <Text>{t(OBSERVATION[observation.kind][0])}</Text>
                  </Tooltip>
                  <Text class={cx(LABEL, "min-w-0 flex-1 text-foreground")}>{observation.note}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {props.stopView.isStale ? (
            <View testID={part(props.testID, "stale")} class={cx(META, "flex-row items-center gap-1.5 text-status-warning")}>
              <Image src={icons["error-warning"]} class="size-3.5 shrink-0 tint-current" accessibilityElementsHidden />
              <Text class="min-w-0 shrink">{props.stopView.hunks.length === 0 ? t("walkthrough.stop.staleAll") : t("walkthrough.stop.stalePartial", { count: props.stopView.missingHunkIds.length })}</Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function FileRun(props: {
  stream: WalkthroughStreamProps;
  run: { path: string; hunks: WalkthroughHunk[] };
  runKey: string;
  expanded: boolean;
  reviewed: boolean;
  note?: string;
  onExpand: () => void;
  onReview?: () => void;
  testID?: string;
}) {
  const comment = useWholeFileComment({
    get fileLabel() { return props.run.path; },
    get origin() { return props.stream.commentOrigin; },
  });
  const fileDiff = computed(() => {
    const patch = mergeRunPatch(props.run.hunks);
    return patch ? fileDiffFromPatch(props.run.path, patch) : undefined;
  });
  return (
    <View testID={props.testID}>
      <View class={props.expanded ? "sticky top-0 z-10 border-b border-interactive-border/35 bg-surface-elevated/80 backdrop-blur-md" : "relative border-b border-interactive-border/20"}>
        <View
          testID={part(props.testID, "toggle")}
          role="button"
          accessibilityState={{ expanded: props.expanded }}
          accessibilityLabel={props.run.path}
          class={cx("group flex-row items-center gap-1.5 px-4 py-1.5 transition-colors hover:bg-interactive-hover/50", props.reviewed ? "text-muted-foreground" : "text-foreground")}
          onPress={props.onExpand}
        >
          <View class="size-5 shrink-0 items-center justify-center text-muted-foreground group-hover:text-foreground">
            <Chevron expanded={props.expanded} />
          </View>
          <FileTypeIcon filePath={props.run.path} class="size-3.5 shrink-0" />
          <ChangedPathLabel path={props.run.path} class={cx(META, "min-w-0 flex-1 font-mono", props.reviewed && "text-muted-foreground")} />
          <WholeFileCommentButton testID={part(props.testID, "comment")} active={comment.isOpen} onClick={comment.toggle} />
          {props.onReview ? <FileReviewedButton testID={part(props.testID, "review")} reviewed={props.reviewed} onToggle={props.onReview} /> : null}
        </View>
        {comment.editor}
      </View>
      {comment.cards}
      {props.expanded ? (
        <>
          {props.note !== undefined ? <Text testID={part(props.testID, "note")} class={cx(META, "px-4 py-1.5 text-muted-foreground")}>{props.note}</Text> : null}
          <WalkthroughHunkRun
            path={props.run.path}
            hunks={props.run.hunks}
            fileDiff={fileDiff()}
            renderSideBySide={props.stream.renderSideBySide}
            wrapLines={props.stream.wrapLines}
            commentOrigin={props.stream.commentOrigin}
            runKey={props.runKey}
            registerFindViewerRef={props.stream.registerFindViewerRef}
            onFindWordRequest={props.stream.onFindWordRequest}
          />
        </>
      ) : null}
    </View>
  );
}

function FileCommentScope(props: { hunk: WalkthroughHunk; directory?: string; review?: ChangeRequestReview | null; children: JSX.Element }) {
  const readable = () => hasReadableName(props.hunk);
  const fileKey = () => {
    const { directory, hunk } = props;
    return directory && (hunk.fileKey !== undefined || !hunk.path.includes("\\"))
      ? diffDraftFileKey(directory, readable() ? hunk.path : hunk.fileKey ?? hunk.path, readable())
      : null;
  };
  return (
    <WalkthroughFileKeyContext.Provider value={fileKey}>
      <ChangeReviewContext.Provider value={() => readable() ? props.review ?? null : null}>{props.children}</ChangeReviewContext.Provider>
    </WalkthroughFileKeyContext.Provider>
  );
}

export function WalkthroughStream(props: WalkthroughStreamProps) {
  const uncoveredOpen = signal(false);
  const local = signal({
    walkthrough: props.view.walkthrough,
    stops: EMPTY_STOPS,
    files: EMPTY_OVERRIDES,
  });
  const current = () => local().walkthrough === props.view.walkthrough ? local() : {
    walkthrough: props.view.walkthrough, stops: EMPTY_STOPS, files: EMPTY_OVERRIDES,
  };
  const collapsedStops = () => props.collapsedStopIds ?? current().stops;
  const toggleStop = (id: string) => {
    if (props.onToggleStopCollapsed) return props.onToggleStopCollapsed(id);
    const state = current();
    const stops = new Set(state.stops);
    if (stops.has(id)) stops.delete(id);
    else stops.add(id);
    local.set({ ...state, stops });
  };
  const expandStop = (id: string) => {
    if (props.onExpandStop) return props.onExpandStop(id);
    const state = current();
    if (!state.stops.has(id)) return;
    const stops = new Set(state.stops);
    stops.delete(id);
    local.set({ ...state, stops });
  };
  const overrideFile = (key: string, path: string, expanded: boolean) => {
    const state = current();
    const files = new Map(state.files);
    files.set(key, { path, expanded });
    local.set({ ...state, files });
  };
  const toggleReview = (path: string) => {
    const state = current();
    const files = new Map([...state.files].filter(([, file]) => file.path !== path));
    if (files.size !== state.files.size) local.set({ ...state, files });
    props.onToggleFileReviewed?.(path);
  };
  let revealed: { request: WalkthroughStreamProps["revealRequest"]; walkthrough: WalkthroughStreamProps["view"]["walkthrough"] } | null = null;
  effect(() => {
    const request = props.revealRequest;
    const walkthrough = props.view.walkthrough;
    if (!request || (revealed?.request === request && revealed.walkthrough === walkthrough)) return;
    revealed = { request, walkthrough };
    untracked(() => {
      if (request.stopId === UNCOVERED_STOP_ID) uncoveredOpen.set(true);
      else expandStop(request.stopId);
      overrideFile(request.runKey, request.path, true);
    });
  });

  const refs = new Map<string, ViewRef>();
  const bounds = new Map<string, Bounds>();
  let scroll: ScrollEvent | undefined;
  let active: string | undefined;
  let jump: string | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    if (releaseTimer !== undefined) clearTimeout(releaseTimer);
    releaseTimer = undefined;
    jump = undefined;
  };
  cleanup(release);
  const findActive = () => {
    if (jump || !scroll) return;
    const top = scroll.offset.y;
    const bottom = top + scroll.size.height * 0.3;
    const visible = props.view.stops.find(({ stop }) => {
      const frame = bounds.get(stop.id);
      return frame && frame.origin.y < bottom && frame.origin.y + frame.size.height > top;
    })?.stop.id;
    if (!visible || active === visible) return;
    active = visible;
    props.onActiveStopChange(visible);
  };
  const alignJump = () => {
    if (jump) refs.get(jump)?.reveal({ animated: false });
  };
  effect(() => {
    const id = props.scrollToStopId;
    if (!id) return;
    untracked(() => {
      expandStop(id);
      if (refs.has(id)) {
        release();
        jump = id;
        alignJump();
        releaseTimer = setTimeout(release, 1200);
      }
      props.onScrollHandled();
    });
  });

  const uncovered = computed(() => groupHunksByFile(props.view.uncoveredHunks));
  const uncoveredCount = () => props.unreviewedOnly
    ? uncovered().reduce((count, run) => props.reviewedPaths?.has(run.identity) ? count : count + run.hunks.length, 0)
    : props.view.uncoveredHunks.length;
  const runs = (id: string, entries: ReturnType<typeof groupHunksByFile>, testID?: string) => entries.map((run, index) => {
    const runKey = `${id}::${index}::${run.hunks.map((hunk) => hunk.id).join(",")}`;
    const reviewed = computed(() => props.reviewedPaths?.has(run.identity) ?? false);
    const hidden = computed(() => props.unreviewedOnly === true && reviewed());
    const expanded = () => current().files.get(runKey)?.expanded ?? !reviewed();
    const note = id === UNCOVERED_STOP_ID && entries.findIndex((entry) => entry.identity === run.identity) === index;
    return () => hidden() ? null : (
      <FileCommentScope hunk={run.hunks[0]} directory={props.commentDirectory} review={props.changeRequestReview}><FileRun
        stream={props}
        run={run}
        runKey={runKey}
        reviewed={reviewed()}
        expanded={expanded()}
        note={note ? props.view.routineNotes?.get(run.identity) : undefined}
        onExpand={() => overrideFile(runKey, run.identity, !expanded())}
        onReview={props.onToggleFileReviewed ? () => toggleReview(run.identity) : undefined}
        testID={part(testID, `file-${index}`)}
      /></FileCommentScope>
    );
  });

  return (
    <ChangeReviewContext.Provider value={() => props.changeRequestReview ?? null}>
    <View testID={props.testID} class="min-h-0 flex-1" onWheel={release} onTouchStartCapture={release} onKeyDown={release}>
      <ScrollableOverlay
        outerClass="min-h-0 flex-1"
        disableHorizontal
        onScroll={(event) => { scroll = event; findActive(); }}
        testID={part(props.testID, "scroll")}
      >
        {props.summary ? <Text class={cx(LABEL, "px-4 pt-4 text-muted-foreground")}>{props.summary}</Text> : null}
        {props.unreviewedOnly && props.allFilesReviewed ? <Text testID={part(props.testID, "all-reviewed")} class={cx(META, "px-4 py-3 text-muted-foreground")}>{t("diffView.reviewed.allReviewed")}</Text> : null}
        {props.view.stops.map((stopView) => {
          const id = stopView.stop.id;
          const testID = part(props.testID, stopElementId(id));
          const files = [...new Set(stopView.hunks.map(walkthroughFileIdentity))];
          const entries = groupHunksByFile(stopView.hunks);
          const collapsed = computed(() => collapsedStops().has(id));
          const reviewedCount = () => files.reduce((count, file) => count + Number(props.reviewedPaths?.has(file) ?? false), 0);
          return (
            <View
              testID={testID}
              class={cx("border-b border-edge", props.activeStopId === id && "bg-interactive-selection/5")}
              ref={(ref) => { refs.set(id, ref); }}
              onLayout={({ bounds: frame }) => {
                bounds.set(id, frame);
                if (jump) alignJump();
                else findActive();
              }}
            >
              <StopHeader stopView={stopView} collapsed={collapsed()} fileCount={files.length} reviewedCount={reviewedCount()} toggle={() => toggleStop(id)} testID={testID} />
              {collapsed() ? null : entries.length > 0 ? runs(id, entries, testID) : (
                <Text class={cx(META, "px-4 pb-4 text-muted-foreground")}>{t("walkthrough.stop.noCode")}</Text>
              )}
            </View>
          );
        })}
        {uncoveredCount() > 0 ? (
          <View testID={part(props.testID, "uncovered")} class="border-b border-edge" onLayout={alignJump}>
            <View
              testID={part(props.testID, "uncovered-toggle")}
              role="button"
              accessibilityState={{ expanded: uncoveredOpen() }}
              class="w-full flex-row items-center gap-2 rounded-[7px] px-2.5 py-3 text-btn-ghost-fg hover:bg-btn-ghost-bg-hover"
              onPress={() => uncoveredOpen.update((open) => !open)}
            >
              <Chevron expanded={uncoveredOpen()} />
              <Text class={cx(LABEL, "font-medium text-muted-foreground")}>{t("walkthrough.uncovered.title", { count: uncoveredCount() })}</Text>
            </View>
            {uncoveredOpen() ? runs(UNCOVERED_STOP_ID, uncovered(), part(props.testID, "uncovered")) : (
              <Text class={cx(META, "pe-4 pb-3 ps-10 text-muted-foreground")}>{t("walkthrough.uncovered.description")}</Text>
            )}
          </View>
        ) : null}
      </ScrollableOverlay>
    </View>
    </ChangeReviewContext.Provider>
  );
}
