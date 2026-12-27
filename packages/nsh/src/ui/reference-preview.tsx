import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { CachedValue } from "@/components/references/referenceCache";
import { commentDraftScope } from "@/components/references/referenceCommentDrafts";
import { REFERENCE_META_TEXT, labelColor, newerTrackerRead, referencePickerItemKey } from "@/components/references/referencePickerItems";
import { foldTrackerCollapsibles } from "@/components/references/trackerCollapsibles";
import type { TrackerItem, TrackerItemSummary } from "@/lib/api/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import { isSettledTrackerState, trackerStateGlyph } from "@/lib/trackers/stateLook";
import type { TrackerDescriptor } from "@/lib/trackers/types";

import { openUrl } from "../host/open-url";
import { oneLine } from "../lib/one-line";
import { t } from "../lib/i18n";
import { CollapsedBody, ReferenceBody, ReferenceMarkdownContext } from "./collapsed-body";
import type { ReferenceMarkdown } from "./collapsed-body";
import { Icon } from "./icon";
import { PreviewDisplayMenu } from "./preview-display-menu";
import { OptionalRefreshButton } from "./preview-refresh-button";
import { CopyReferenceLinkButton, HostLink } from "./reference-link-buttons";
import { ReferenceCommentsSection } from "./reference-comments-section";
import { trackerTimeline } from "./reference-timeline-entries";
import { RelatedTrackerItem, TrackerItemMeta } from "./tracker-item-meta";
import { part, type ReferencePreviewPurpose, type ReferencePreviewDisplay, type ReferencePreviewProps, DEFAULT_DISPLAY, relativeLabel, mapDetail } from "./reference-preview-model";
import { StatePill, PreviewFrame } from "./reference-preview-parts";
import { RepositoryPreview } from "./reference-preview-repository";

export { ChecksSummaryLine } from "./reference-pull-details";
export type { RevisionChoice } from "./reference-pull-details";
export { StatePill } from "./reference-preview-parts";
export type { ReferencePreviewDisplay, ReferencePreviewProps } from "./reference-preview-model";

function SubIssuesSection(props: { issue: TrackerItem; onOpen?: (issue: TrackerItemSummary) => void; testID?: string }) {
  return () => {
    const subIssues = props.issue.children ?? [];
    if (subIssues.length === 0) return null;
    const done = subIssues.filter((sub) => isSettledTrackerState(sub.state?.category)).length;
    return (
      <View testID={props.testID} class="flex-col gap-2 border-t border-edge pt-4">
        <View class="flex-row items-center gap-2">
          <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{t("references.picker.preview.subIssues")}</Text>
          {props.issue.childrenMore ? null : (
            <Text class={`text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums ${REFERENCE_META_TEXT}`}>{`${done}/${subIssues.length}`}</Text>
          )}
        </View>
        <View class="flex-col gap-1.5">
          {subIssues.map((sub) => (
            <RelatedTrackerItem issue={sub} onOpen={props.onOpen} showAssignee />
          ))}
        </View>
        {props.issue.childrenMore ? (
          <View role="link" onPress={() => void openUrl(props.issue.url)} class={`self-start flex-row items-center gap-1 ${REFERENCE_META_TEXT}`}>
            <Text class={`text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`}>{t("references.picker.preview.subIssuesMore", { count: subIssues.length })}</Text>
            <Icon name="external-link" class="size-3.5" />
          </View>
        ) : null}
      </View>
    );
  };
}

function TrackerPreview(props: {
  issue: TrackerItemSummary;
  detail: CachedValue<TrackerItem>;
  purpose: ReferencePreviewPurpose;
  pinned: boolean;
  now: number;
  footer?: JSX.Element;
  stateControl?: JSX.Element;
  reply?: JSX.Element;
  onOpenIssue?: (issue: TrackerItemSummary) => void;
  onRefresh?: () => Promise<void>;
  descriptor: (id: string) => TrackerDescriptor;
  display?: ReferencePreviewDisplay;
  onDisplayChange?: (display: ReferencePreviewDisplay) => void;
  testID?: string;
}) {
  const localDisplay = signal(DEFAULT_DISPLAY);
  const display = () => props.display ?? localDisplay();
  const changeDisplay = (next: ReferencePreviewDisplay) => {
    localDisplay.set(next);
    props.onDisplayChange?.(next);
  };
  const full = () => (props.detail.status === "ready" && props.detail.value.id === props.issue.id ? props.detail.value : null);
  const issue = () => newerTrackerRead(props.issue, full());
  const descriptor = () => props.descriptor(issue().provider);
  const capabilities = () => descriptor().capabilities;
  const look = () => trackerStateGlyph(issue().state?.category);
  const labels = () =>
    capabilities().labels
      ? (issue().labels ?? full()?.labels ?? props.issue.labels ?? []).map((label) => ({ name: label.name, color: labelColor(label.color) }))
      : [];
  const parent = () => (capabilities().children ? issue().parent ?? full()?.parent ?? props.issue.parent ?? null : null);
  const readDetail = computed(() => props.detail);
  const newestFirst = computed(() => display().newestFirst);
  const comments = computed(() => mapDetail(readDetail(), (value) => trackerTimeline(value, newestFirst())));

  const footer = () =>
    props.footer ?? (
      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
        {props.purpose === "worktree" ? t("references.picker.preview.worktree.issue") : t("references.picker.preview.sends.tracker")}
      </Text>
    );

  const header = (
    <>
      <View class="flex-row items-center gap-2">
        {props.stateControl ??
          (issue().state?.name ? <StatePill testID={part(props.testID, "state")} icon={look().icon} color={look().color} label={issue().state?.name ?? ""} /> : null)}
        <Text testID={part(props.testID, "number")} class={`min-w-0 shrink truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`}>
          {issue().identifier}
        </Text>
        <OptionalRefreshButton testID={part(props.testID, "refresh")} onRefresh={props.onRefresh} className="ms-auto" />
        <CopyReferenceLinkButton testID={part(props.testID, "copy-link")} url={issue().url} class={props.onRefresh ? undefined : "ms-auto"} />
        <HostLink testID={part(props.testID, "host-link")} url={issue().url} label={descriptor().name} />
        <PreviewDisplayMenu referencePreviewNewestFirst={display().newestFirst} referencePreviewCollapseDescription={display().collapseDescription}
          onDisplayChange={(changes) => changeDisplay({
            newestFirst: changes.referencePreviewNewestFirst ?? display().newestFirst,
            collapseDescription: changes.referencePreviewCollapseDescription ?? display().collapseDescription,
          })} testID={part(props.testID, "display")} />
      </View>
      <Text testID={part(props.testID, "title")} class="text-[14px] leading-5 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">
        {issue().title}
      </Text>
    </>
  );

  return (
    <PreviewFrame
      testID={props.testID}
      pinned={props.pinned}
      footer={footer()}
      header={header}
      meta={
        <TrackerItemMeta
          issue={issue()}
          parent={parent()}
          assignee={issue().assignee?.name}
          updated={relativeLabel(issue().updatedAt, props.now)}
          labels={labels()}
          capabilities={capabilities()}
          onOpenIssue={props.onOpenIssue}
        />
      }
    >
      <>
        <View testID={part(props.testID, "body")} class="min-w-0 flex-1">
          {props.detail.status === "loading" || props.detail.status === "idle" ? (
            <View class="flex-row items-center gap-2 pb-1 pt-0.5">
              <Icon name="loader-4" class="size-3.5 animate-spin text-muted-foreground" />
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.loading")}</Text>
            </View>
          ) : props.detail.status === "error" ? (
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error-text">{t("references.picker.error.load", { error: oneLine(props.detail.error) })}</Text>
          ) : full()?.description?.trim() ? (
            <CollapsedBody collapsed={display().collapseDescription}>
              <ReferenceBody content={foldTrackerCollapsibles(full()?.description ?? "")} />
            </CollapsedBody>
          ) : (
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.preview.noDescription")}</Text>
          )}
        </View>
        {(() => {
          const loaded = full();
          return loaded && capabilities().children ? (
            <SubIssuesSection testID={part(props.testID, "sub-issues")} issue={loaded} onOpen={props.onOpenIssue} />
          ) : null;
        })()}
        {props.detail.status === "ready" ? <ReferenceCommentsSection state={comments()} total={null} now={props.now} /> : null}
        {capabilities().comments ? props.reply : null}
      </>
    </PreviewFrame>
  );
}

export function ReferencePreview(props: ReferencePreviewProps) {
  const providerOf = (id: string) => props.sourceControlProvider?.(id) ?? unknownProviderDescriptor(id);
  const trackerOf = (id: string) => props.trackerDescriptor?.(id) ?? unknownTrackerDescriptor(id);
  const commentAccount = () => {
    const context = props.repositoryReadContext ?? null;
    return context && context !== "missing" ? [context.provider, context.instance, context.accountId].join("\u0000") : "";
  };

  const repositories = computed(() => {
    const item = props.item;
    return item?.source === "repository" ? [item] : [];
  });
  const trackerItems = computed(() => {
    const item = props.item;
    return item?.source === "tracker" ? [item] : [];
  });
  const empty = computed(() => !props.item);
  const markdown = (): ReferenceMarkdown => ({ rewrite: props.rewriteMarkdown, links: props.referenceLinks, openLink: props.onOpenLink });
  return (
    <ReferenceMarkdownContext.Provider value={markdown}>
      <If when={empty()}>
        <View testID={props.testID} class="h-full items-center justify-center px-6">
          <Text class="text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.preview.empty")}</Text>
        </View>
      </If>
      <Each of={trackerItems()} key={referencePickerItemKey}>{(item) => (
        <TrackerPreview
          testID={props.testID}
          issue={item().item}
          detail={props.trackerDetail}
          purpose={props.purpose}
          pinned={props.pinned}
          now={props.now}
          footer={props.footer}
          stateControl={props.trackerStateControl}
          reply={props.reply}
          onOpenIssue={props.onOpenTrackerItem}
          onRefresh={props.onRefresh}
          descriptor={trackerOf}
          display={props.display}
          onDisplayChange={props.onDisplayChange}
        />
      )}</Each>
      <Each of={repositories()} key={referencePickerItemKey}>{(item) => {
        const descriptor = computed(() => providerOf(item().reference.provider));
        return (
      <RepositoryPreview
        reference={item().reference}
        directory={props.directory} pullStatus={props.pullStatus} purpose={props.purpose} pinned={props.pinned}
        includeDiff={props.includeDiff} onIncludeDiffChange={props.onIncludeDiffChange} now={props.now}
        footer={props.footer} pullLinks={props.pullLinks} reply={props.reply}
        labelsControl={props.labelsControl} reviewersControl={props.reviewersControl} assigneesControl={props.assigneesControl}
        onOpenChecks={props.onOpenChecks} commentAttachments={props.commentAttachments} stateMenu={props.stateMenu}
        onRefresh={props.onRefresh} threadActions={props.threadActions} reviewWrites={props.reviewWrites} baseChange={props.baseChange}
        onOpenStackLayer={props.onOpenStackLayer} revisionChoice={props.revisionChoice} onSaveText={props.onSaveText}
        sourceControlProvider={props.sourceControlProvider} trackerDescriptor={props.trackerDescriptor}
        display={props.display} onDisplayChange={props.onDisplayChange} repositoryReadContext={props.repositoryReadContext}
        rewriteMarkdown={props.rewriteMarkdown} referenceLinks={props.referenceLinks}
        textDraft={props.textDraft} onTextDraftChange={props.onTextDraftChange} testID={props.testID}
        detail={props.repositoryDetail}
        descriptor={descriptor()}
        commentActions={
          descriptor().features.commentEdit && props.commentActions
            ? { ...props.commentActions, draftScope: commentDraftScope(getRuntimeKey(), props.directory, commentAccount(), item().reference.url) }
            : undefined
        }
      />
        );
      }}</Each>
    </ReferenceMarkdownContext.Provider>
  );
}
