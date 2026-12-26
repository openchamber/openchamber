import { Image, signal, Text, token, View } from "nsh";
import type { PressEvent } from "nsh";

import { labelColor, REFERENCE_META_TEXT, referenceNumberLabel, relativeTimeOf, repositoryStateLook, TRACKER_PRIORITY_KEYS } from "@/components/references/referencePickerItems";
import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import type { CISummary, ChangeRequestListStatus, Label, RepositoryDiscussionReference, TrackerLabel, TrackerProgress } from "@/lib/api/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import type { TrackerDescriptor } from "@/lib/api/types";
import { trackerStateGlyph } from "@/lib/trackers/stateLook";
import { t } from "../lib/i18n";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";

type ChipLabel = { name: string; color: string | null };

const META = `text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`;
// On a phone the shell drops the typography-* sizes, so the picker rows inherit the 16 px base
// like React's; the hardcoded desktop sizes read too small there.
const META_MOBILE = `text-[16px] leading-[23px] ${REFERENCE_META_TEXT}`;
const rowMeta = (mobile?: boolean) => mobile ? META_MOBILE : META;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const toLabels = (labels: ReadonlyArray<Label | TrackerLabel> | undefined): ChipLabel[] =>
  (labels ?? []).map((label) => ({ name: label.name, color: labelColor(label.color) }));

const colorClass = (cssColor: string) => {
  const name = /^var\(--([\w-]+)\)$/.exec(cssColor)?.[1];
  return name ? `text-${name}` : "";
};

const rowAvatarUrl = (url: string): string => {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "avatars.githubusercontent.com") return url;
    parsed.searchParams.set("s", "32");
    return parsed.toString();
  } catch {
    return url;
  }
};

export function RowPerson(props: { name: string; avatarUrl: string | null | undefined; testID?: string; mobile?: boolean; onAvatarError?: (url: string) => void }) {
  const broken = signal<string | null>(null);
  return () => {
    const url = props.avatarUrl;
    return (
      <View testID={props.testID} class="min-w-0 flex-row items-center gap-1">
        {url && broken() !== url ? (
          <Image
            testID={part(props.testID, "avatar")}
            src={rowAvatarUrl(url)}
            accessibilityElementsHidden
            class="size-4 shrink-0 rounded-full bg-surface-muted"
            onError={() => {
              broken.set(url);
              props.onAvatarError?.(url);
            }}
          />
        ) : (
          <View testID={part(props.testID, "initial")} class="size-4 shrink-0 items-center justify-center rounded-full bg-surface-muted">
            <Text class="text-[10px] leading-[10px]">{props.name.slice(0, 1).toUpperCase()}</Text>
          </View>
        )}
        <Text class={cx(rowMeta(props.mobile), "truncate")}>{props.name}</Text>
      </View>
    );
  };
}

export function ReferenceLabelChips(props: { labels: ChipLabel[]; max?: number; testID?: string; mobile?: boolean }) {
  return () => {
    if (props.labels.length === 0) return null;
    const shown = props.max === undefined ? props.labels : props.labels.slice(0, props.max);
    const hidden = props.labels.length - shown.length;
    return (
      <View testID={props.testID} class="min-w-0 shrink flex-row flex-wrap items-center gap-1">
        {shown.map((label, index) => (
          <View testID={part(props.testID, `label-${index}`)} class="max-w-[144px] min-w-0 flex-row items-center">
            <View class="me-1 size-1.5 rounded-full" style={{ backgroundColor: label.color ?? token("surface-muted-foreground") }} />
            <Text class={cx(rowMeta(props.mobile), "min-w-0 shrink truncate")}>{label.name}</Text>
          </View>
        ))}
        {hidden > 0 ? <Text testID={part(props.testID, "more")} class={rowMeta(props.mobile)}>{`+${hidden}`}</Text> : null}
      </View>
    );
  };
}

function SubIssueCount(props: { progress: TrackerProgress; testID?: string; mobile?: boolean }) {
  const label = () => (props.progress.more
    ? t("references.picker.tracker.childrenMany", { count: props.progress.total })
    : t("references.picker.tracker.childrenDone", { done: props.progress.done, total: props.progress.total }));
  return (
    <View testID={props.testID} accessibilityLabel={label()} tooltip={<Text>{label()}</Text>} class="flex-row items-center gap-0.5">
      <Icon name="node-tree" class="size-3.5" />
      <Text class={cx(rowMeta(props.mobile), "tabular-nums")}>{props.progress.more ? `${props.progress.total}+` : `${props.progress.done}/${props.progress.total}`}</Text>
    </View>
  );
}

export function DiscussionCategory(props: { category: RepositoryDiscussionReference["category"]; testID?: string; mobile?: boolean }) {
  return (
    <View testID={props.testID} class="min-w-0 max-w-[192px] flex-row items-center gap-1">
      {props.category.emoji ? <Text accessibilityElementsHidden class={cx(rowMeta(props.mobile), "shrink-0")}>{props.category.emoji}</Text> : null}
      <Text class={cx(rowMeta(props.mobile), "truncate")}>{props.category.name}</Text>
    </View>
  );
}

export function ChecksGlyph(props: { checks: CISummary | null; testID?: string }) {
  return () => {
    const checks = props.checks;
    if (!checks || checks.total === 0) return null;
    if (checks.state === "failure") return <Icon testID={props.testID} name="close-circle" class="size-3.5 text-status-error" />;
    if (checks.state === "pending") return <Icon testID={props.testID} name="time" class="size-3.5 text-status-warning" />;
    if (checks.state === "success") return <Icon testID={props.testID} name="checkbox-circle" class="size-3.5 text-status-success" />;
    return null;
  };
}

export type ReferencePickerRowProps = {
  item: ReferencePickerItem;
  pullStatus: ChangeRequestListStatus | null;
  highlighted: boolean;
  checked: boolean | null;
  diffIncluded: boolean;
  showRepository?: boolean;
  now: number;
  onHighlight: () => void;
  onToggle: () => void;
  onActivate: () => void;
  sourceControlProvider?: SourceControlProviderDescriptor;
  trackerDescriptor?: TrackerDescriptor;
  mobile?: boolean;
  testID?: string;
};

export function ReferencePickerRow(props: ReferencePickerRowProps) {
  return () => {
    const item = props.item;
    const repository = item.source === "repository" ? item.reference : null;
    const tracker = item.source === "tracker" ? item.item : null;
    const descriptor = props.sourceControlProvider ?? unknownProviderDescriptor(repository?.provider ?? "");
    const capabilities = (props.trackerDescriptor ?? unknownTrackerDescriptor(item.source === "tracker" ? item.provider : "")).capabilities;
    const look = repository ? repositoryStateLook(repository, props.pullStatus) : trackerStateGlyph(tracker?.state?.category);
    const title = repository ? repository.title : tracker?.title ?? "";
    const id = repository ? referenceNumberLabel(repository, descriptor) : tracker?.identifier ?? "";
    const updated = relativeTimeOf(repository ? repository.updatedAt : tracker?.updatedAt, props.now);
    const labels = toLabels(repository ? repository.labels : (capabilities.labels ? tracker?.labels : undefined));
    const iconName: IconName = look.icon;
    const meta = rowMeta(props.mobile);
    return (
      <View
        testID={props.testID}
        role="option"
        accessibilityState={{ selected: props.highlighted }}
        onPress={(event: PressEvent) => {
          props.onHighlight();
          if (event.clickCount === 2) props.onActivate();
        }}
        class={cx(
          "flex-row items-start gap-2.5 rounded-lg px-2.5 py-2.5 transition-colors",
          props.highlighted ? "bg-interactive-selection/70 text-interactive-selection-foreground" : "hover:bg-interactive-hover/60",
        )}
      >
        {props.checked !== null ? (
          <View class="h-5 flex-row items-center">
            <Checkbox
              testID={part(props.testID, "checkbox")}
              checked={props.checked}
              onChange={() => props.onToggle()}
              ariaLabel={t("references.picker.row.selectAria", { id })}
            />
          </View>
        ) : null}
        <Icon testID={part(props.testID, "state")} name={iconName} class={cx("mt-0.5 size-4 shrink-0", colorClass(look.color))} />
        <View class="min-w-0 flex-1">
          {tracker?.parent && capabilities.children ? (
            <View testID={part(props.testID, "parent")} class="mb-0.5 min-w-0 flex-row items-center gap-1">
              <Icon name="corner-down-right" class={cx("size-3.5 shrink-0", REFERENCE_META_TEXT)} />
              <Text class={cx(meta, "shrink-0 font-mono")}>{tracker.parent.identifier}</Text>
              <Text class={cx(meta, "truncate")}>{tracker.parent.title}</Text>
            </View>
          ) : null}
          <Text
            testID={part(props.testID, "title")}
            style={{ numberOfLines: 2 }}
            class={cx(props.mobile ? "text-[16px] leading-[23px] font-semibold" : "text-[14px] leading-[20px] font-semibold", props.highlighted ? null : "text-foreground")}
          >
            {title}
          </Text>
          <View testID={part(props.testID, "meta")} class="mt-0.5 min-w-0 flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
            <Text testID={part(props.testID, "id")} class={cx(meta, "font-mono")}>{id}</Text>
            {repository?.author ? <RowPerson testID={part(props.testID, "author")} mobile={props.mobile} name={repository.author.login} avatarUrl={repository.author.avatarUrl} /> : null}
            {tracker?.assignee ? <RowPerson testID={part(props.testID, "assignee")} mobile={props.mobile} name={tracker.assignee.name || "—"} avatarUrl={tracker.assignee.avatarUrl} /> : null}
            {updated ? (
              <Text testID={part(props.testID, "updated")} class={meta}>
                {updated.key === "common.relative.justNow" ? t(updated.key) : t(updated.key, { count: updated.count })}
              </Text>
            ) : null}
            {repository && repository.commentCount > 0 ? (
              <View testID={part(props.testID, "comments")} class="flex-row items-center gap-0.5">
                <Icon name="chat-1" class={cx("size-3.5", REFERENCE_META_TEXT)} />
                <Text class={meta}>{String(repository.commentCount)}</Text>
              </View>
            ) : null}
            {repository?.kind === "discussion" ? (
              <>
                {repository.upvotes > 0 ? (
                  <View
                    testID={part(props.testID, "upvotes")}
                    tooltip={<Text>{t("references.picker.discussion.upvotesTitle", { count: repository.upvotes })}</Text>}
                    class="flex-row items-center gap-0.5"
                  >
                    <Icon name="arrow-up" class={cx("size-3.5", REFERENCE_META_TEXT)} />
                    <Text class={meta}>{String(repository.upvotes)}</Text>
                  </View>
                ) : null}
                <DiscussionCategory testID={part(props.testID, "category")} mobile={props.mobile} category={repository.category} />
              </>
            ) : null}
            {repository?.kind === "pull" && props.diffIncluded ? (
              <View testID={part(props.testID, "diff")} tooltip={<Text>{t("references.picker.preview.includeDiff")}</Text>} class="flex-row items-center gap-0.5">
                <Icon name="file-code" class={cx("size-3.5", REFERENCE_META_TEXT)} />
              </View>
            ) : null}
            {tracker?.progress && capabilities.children ? <SubIssueCount testID={part(props.testID, "progress")} mobile={props.mobile} progress={tracker.progress} /> : null}
            {tracker?.priority && tracker.priority !== "none" && capabilities.priority ? (
              <Text testID={part(props.testID, "priority")} class={meta}>{t(TRACKER_PRIORITY_KEYS[tracker.priority])}</Text>
            ) : null}
            {repository && (props.showRepository || repository.sourceRepo.source === "upstream") ? (
              <Text testID={part(props.testID, "repository")} class="rounded bg-status-info-background px-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-info-text">
                {joinProjectPath(repository.sourceRepo.owner, repository.sourceRepo.repo)}
              </Text>
            ) : null}
            {labels.length > 0 ? <ReferenceLabelChips testID={part(props.testID, "labels")} labels={labels} mobile={props.mobile} max={2} /> : null}
          </View>
        </View>
      </View>
    );
  };
}
