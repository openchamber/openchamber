import { Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ReferenceThreadActions } from "@/components/references/ReferenceComments";
import type { CachedValue } from "@/components/references/referenceCache";
import type { CISummary, ChangeRequestRevision, ChangeRequestRevisionKind, RepositoryReference, RepositoryReferenceDetail } from "@/lib/api/types";

import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button } from "./button";
import { DiffCount } from "./diff-count/diff-count";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { LoadError, MetaRow } from "./reference-meta-editors";
import { ChecksGlyph } from "./reference-picker-row";
import { ReferenceReviews } from "./reference-reviews";
import type { ReferenceReviewsProps } from "./reference-reviews";
import { rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";
import { TooltipContent } from "./tooltip";

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export type RevisionChoice = {
  revisions: ChangeRequestRevision[];
  selected: string | null;
  onSelect: (sha: string | null) => void;
};

const checksSummaryText = (checks: CISummary) => {
  if (checks.state === "failure") return t("references.picker.preview.checksFailed", { failed: checks.failure, total: checks.total });
  if (checks.state === "pending") return t("references.picker.preview.checksPending", { pending: checks.pending, total: checks.total });
  if (checks.state === "success") return t("references.picker.preview.checksPassed");
  return null;
};

export function ChecksSummaryLine(props: { checks: CISummary }) {
  return (
    <>
      <ChecksGlyph checks={props.checks} />
      {checksSummaryText(props.checks) ? <Text>{checksSummaryText(props.checks)}</Text> : null}
    </>
  );
}

const revisionKindLabel = (kind: ChangeRequestRevisionKind) => {
  switch (kind) {
    case "rework":
      return t("references.picker.preview.revision.kind.rework");
    case "trivial-rebase":
      return t("references.picker.preview.revision.kind.trivialRebase");
    case "merge-first-parent-update":
      return t("references.picker.preview.revision.kind.mergeUpdate");
    case "no-code-change":
      return t("references.picker.preview.revision.kind.noCodeChange");
    default:
      return t("references.picker.preview.revision.kind.noChange");
  }
};

const Pending = () => <Icon name="loader-4" class="size-3.5 animate-spin text-muted-foreground" />;

function RevisionPicker(props: { choice: RevisionChoice; testID?: string }) {
  const latest = () => props.choice.revisions.at(-1);
  const shown = () => props.choice.revisions.find((revision) => revision.sha === props.choice.selected) ?? latest();
  const labelOf = (revision: ChangeRequestRevision) =>
    revision.sha === latest()?.sha
      ? t("references.picker.preview.revision.latest", { number: revision.number })
      : t("references.picker.preview.revision.number", { number: revision.number });
  const shas = memo(() => props.choice.revisions.map((revision) => revision.sha).reverse(), (before, after) => before.join() === after.join());
  const revisionOf = (sha: string) => props.choice.revisions.find((revision) => revision.sha === sha);
  const rowLabel = (sha: string) => {
    const revision = revisionOf(sha);
    return revision ? labelOf(revision) : "";
  };
  const rowKind = (sha: string) => {
    const kind = revisionOf(sha)?.kind;
    return kind && kind !== "rework" ? revisionKindLabel(kind) : undefined;
  };
  return (
    <If when={shas().length > 1}>
      <DropdownMenu
        align="start"
        contentClass="w-64"
        trigger={
          <TooltipView
            tooltip={rowTooltip(<Text>{t("contextTooltips.tracker.choosePatchset")}</Text>)}
            testID={props.testID}
            role="button"
            accessibilityLabel={t("references.picker.preview.revision.label")}
            class={`${dropdownTriggerVariants()} min-w-0 max-w-[14rem]`}
          >
            <DropdownTriggerEdges />
            <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{rowLabel(shown()?.sha ?? "")}</Text>
            <Icon name="arrow-down-s" class="size-3.5" />
          </TooltipView>
        }
      >
        <DropdownMenuRadioGroup value={shown()?.sha ?? null} onValueChange={(value: string) => props.choice.onSelect(value === latest()?.sha ? null : value)}>
          <Each of={shas()}>
            {(sha) => <DropdownMenuRadioItem value={sha()} label={rowLabel(sha())} detail={rowKind(sha())} truncate />}
          </Each>
        </DropdownMenuRadioGroup>
      </DropdownMenu>
    </If>
  );
}

export function PullDetailRows(props: {
  detail: CachedValue<RepositoryReferenceDetail>;
  reference: RepositoryReference;
  checks: CachedValue<CISummary | null>;
  links?: JSX.Element;
  onOpenChecks?: () => void;
  revisionChoice?: RevisionChoice;
  reviewersControl?: JSX.Element;
  reviewActions?: ReferenceThreadActions["reviews"];
  reviewWrites?: Partial<Pick<ReferenceReviewsProps, "sourceControlProvider" | "sourceControlAuthEntry" | "changeRequestDismissReview" | "newMutationKey">>;
  testID?: string;
}) {
  const pull = memo(() => (props.detail.status === "ready" ? props.detail.value.pull ?? null : null));
  const showsReviews = memo(() => Boolean(pull() || props.reviewersControl));
  const reviews = memo(() => (showsReviews() ? [true] : []), (before, after) => before.length === after.length);
  const counts = () => {
    const detail = props.detail;
    const current = pull();
    if (detail.status === "error") return <LoadError error={detail.error} />;
    if (!current) return <Pending />;
    return (
      <View class="flex-row items-center gap-2">
        <DiffCount added={current.additions} removed={current.deletions} />
        <View class="flex-row items-center gap-0.5">
          <Icon name="file-list-2" class="size-3.5 text-muted-foreground" />
          <Text class="text-muted-foreground">{String(current.changedFiles)}</Text>
        </View>
      </View>
    );
  };
  const changes = () => (
    <MetaRow label={t("references.picker.preview.changes")}>
      <View testID={part(props.testID, "changes")} class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <If when={props.revisionChoice}>
          {(choice) => <RevisionPicker choice={choice()} testID={part(props.testID, "revision")} />}
        </If>
        {counts}
        {props.links}
      </View>
    </MetaRow>
  );
  const checkRow = () => {
    const checks = props.checks;
    return checks.status === "ready" ? (
      checks.value && checks.value.total > 0 ? (
        <MetaRow label={t("references.picker.preview.checks")}>
          {props.onOpenChecks ? (
            <Button
              testID={part(props.testID, "checks")}
              variant="ghost"
              size="xs"
              onPress={props.onOpenChecks}
              tooltip={<TooltipContent sideOffset={6}><Text>{t("contextTooltips.tracker.showChecks")}</Text></TooltipContent>}
              class="-ms-1.5 gap-1.5 self-start px-1.5 font-normal text-muted-foreground"
            >
              <ChecksSummaryLine checks={checks.value} />
              <Icon name="arrow-right-s" class="size-3.5 opacity-60" />
            </Button>
          ) : (
            <View testID={part(props.testID, "checks")} class={`flex-row items-center gap-1.5 ${touchType() ? "pb-px" : "pb-[0.1875rem]"}`}>
              <ChecksSummaryLine checks={checks.value} />
            </View>
          )}
        </MetaRow>
      ) : null
    ) : (
      <MetaRow label={t("references.picker.preview.checks")}>{checks.status === "error" ? <LoadError error={checks.error} /> : <Pending />}</MetaRow>
    );
  };
  return (
    <>
      {changes}
      {checkRow}
      <Each of={reviews()} key={() => "reviews"}>{() => (
        <ReferenceReviews
          pull={pull()}
          reference={props.reference}
          reviewersControl={props.reviewersControl}
          actions={props.reviewActions}
          sourceControlProvider={props.reviewWrites?.sourceControlProvider}
          sourceControlAuthEntry={props.reviewWrites?.sourceControlAuthEntry}
          changeRequestDismissReview={props.reviewWrites?.changeRequestDismissReview}
          newMutationKey={props.reviewWrites?.newMutationKey}
        />
      )}</Each>
    </>
  );
}
