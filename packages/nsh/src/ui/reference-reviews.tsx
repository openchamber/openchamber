import { cleanup, keymap, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { dismissibleReviews, type ReviewDismissMode } from "@/components/references/reviewDismissal";
import { mergeReviewerEntries, type ReviewerEntry } from "@/components/references/reviewerEntries";
import type { RepositoryReference, RepositoryReferenceDetail, RepositoryReferenceReview, SourceControlReadContext } from "@/lib/api/types";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { reviewDismissMode, reviewUndismiss } from "@/lib/source-control/reviewDismissal";
import type { SourceControlReviewWrites } from "@/lib/source-control/types";
import type { useSourceControlAuthEntry } from "@/stores/useSourceControlAuthStore";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MetaRow } from "./reference-meta-editors";
import { ReviewerState } from "./reviewer-chip";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";

export type ReviewActionsTarget = { context: SourceControlReadContext; onChanged: () => void };

export type ChangeRequestDismissReview = SourceControlReviewWrites["changeRequestDismissReview"];

type SourceControlAuthEntry = ReturnType<typeof useSourceControlAuthEntry>;

type FailureKey =
  | "references.picker.preview.review.withdrawFailed"
  | "references.picker.preview.review.dismissFailed"
  | "references.picker.preview.review.restoreFailed";

const REVIEW_DECISION_KEYS = {
  approved: "references.picker.preview.review.approved",
  changes_requested: "references.picker.preview.review.changesRequested",
  review_required: "references.picker.preview.review.required",
} as const;

const REVIEW_ACTIONS_CLASS = "size-5 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

function DismissReviewDialog(props: {
  review: RepositoryReferenceReview;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (message: string) => void;
  testID?: string;
}) {
  const message = signal("");
  const ready = () => message().trim().length > 0 && !props.busy;
  const submit = () => {
    if (ready()) props.onConfirm(message().trim());
  };
  let unbind: (() => void)[] = [];
  const release = () => {
    for (const off of unbind) off();
    unbind = [];
  };
  cleanup(release);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !props.busy) props.onCancel();
      }}
    >
      <DialogContent testID={props.testID} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("references.picker.preview.review.dismiss")}</DialogTitle>
          <DialogDescription>{t("references.picker.preview.review.dismissMessage", { reviewer: props.review.author?.login ?? "" })}</DialogDescription>
        </DialogHeader>
        <View
          onFocusIn={() => {
            release();
            const options = { forFocus: true, when: "always", overFocused: true } as const;
            unbind = [keymap.bind("mod+enter", submit, options), keymap.bind("ctrl+enter", submit, options)];
          }}
          onFocusOut={release}
        >
          <Textarea
            testID={sub(props.testID, "message")}
            simple
            value={message()}
            onChange={(next) => message.set(next)}
            placeholder={t("references.picker.preview.review.dismissPlaceholder")}
            accessibilityLabel={t("references.picker.preview.review.dismissPlaceholder")}
            disabled={props.busy}
          />
        </View>
        {message().trim() ? null : (
          <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.preview.review.dismissRequired")}</Text>
        )}
        <DialogFooter>
          <Button testID={sub(props.testID, "cancel")} size="sm" variant="outline" onPress={() => props.onCancel()} disabled={props.busy} label={t("dialog.common.actions.cancel")} />
          <Button testID={sub(props.testID, "confirm")} size="sm" onPress={submit} disabled={!ready()} label={t("references.picker.preview.review.dismiss")} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type ReviewerRowsProps = {
  entries: ReviewerEntry[];
  mode: ReviewDismissMode | null;
  canUndismiss: boolean;
  viewerLogin: string | null;
  target?: ReviewActionsTarget;
  reference: RepositoryReference;
  trailing?: JSX.Element;
  changeRequestDismissReview?: ChangeRequestDismissReview;
  newMutationKey?: () => string;
  testID?: string;
};

export function ReviewerRows(props: ReviewerRowsProps) {
  const canAct = () => props.target !== undefined && props.viewerLogin !== null;
  const dismissible = () => {
    const byLogin = new Map<string, RepositoryReferenceReview>();
    if (!canAct()) return byLogin;
    for (const review of dismissibleReviews(props.entries.flatMap((entry) => entry.reviews), props.mode, props.viewerLogin)) {
      const login = review.author?.login;
      if (login && !byLogin.has(login)) byLogin.set(login, review);
    }
    return byLogin;
  };
  const dismissing = signal<RepositoryReferenceReview | null>(null);
  const busy = signal(false);

  const write = async (intent: { reviewId?: string; message?: string; dismissed?: boolean }, failure: FailureKey) => {
    const target = props.target;
    if (!target || busy()) return;
    busy.set(true);
    try {
      if (!props.changeRequestDismissReview) throw new Error(t(failure));
      await props.changeRequestDismissReview({
        ...target.context,
        idempotencyKey: props.newMutationKey?.() ?? `${Date.now()}`,
        target: { project: { owner: props.reference.sourceRepo.owner, name: props.reference.sourceRepo.repo }, number: props.reference.number },
        ...intent,
      });
      dismissing.set(null);
      target.onChanged();
    } catch (error) {
      toast.error(t(failure), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      busy.set(false);
    }
  };

  return (
    <>
      {props.entries.map((entry) => {
        const rowID = sub(props.testID, entry.key);
        const action = () => {
          const review = dismissible().get(entry.person.login);
          return review?.state === entry.state ? review : undefined;
        };
        const restoring = () => (canAct() && props.canUndismiss && entry.state === "dismissed"
          ? entry.reviews.find((review) => review.state === "dismissed")
          : undefined);
        const canDismiss = memo(() => action() !== undefined);
        const canRestore = memo(() => restoring() !== undefined);
        const hasMenu = memo(() => canDismiss() || canRestore());
        return (
          <View testID={rowID} class="min-w-0 flex-row items-center gap-1">
            <ReviewerState person={entry.person} state={entry.state} />
            {hasMenu() ? (
              <DropdownMenu
                testID={sub(rowID, "menu")}
                align="end"
                contentClass="w-44"
                trigger={
                  <TooltipView
                    tooltip={rowTooltip(<Text>{t("references.picker.preview.review.actions")}</Text>, { sideOffset: 0 })}
                    testID={sub(rowID, "actions")}
                    role="button"
                    focusable
                    accessibilityLabel={t("references.picker.preview.review.actions")}
                    class={REVIEW_ACTIONS_CLASS}
                  >
                    <Icon name="more" class="size-3.5" />
                  </TooltipView>
                }
              >
                {canDismiss() ? (
                  <DropdownMenuItem
                    testID={sub(rowID, props.mode === "own" ? "withdraw" : "dismiss")}
                    icon="close-circle"
                    disabled={busy()}
                    label={t(props.mode === "own" ? "references.picker.preview.review.withdraw" : "references.picker.preview.review.dismiss")}
                    onSelect={() => {
                      const review = action();
                      if (props.mode === "own") void write({}, "references.picker.preview.review.withdrawFailed");
                      else if (review) dismissing.set(review);
                    }}
                  />
                ) : null}
                {canRestore() ? (
                  <DropdownMenuItem
                    testID={sub(rowID, "restore")}
                    icon="refresh"
                    disabled={busy()}
                    label={t("references.picker.preview.review.restore")}
                    onSelect={() => void write({ reviewId: restoring()?.id, dismissed: false }, "references.picker.preview.review.restoreFailed")}
                  />
                ) : null}
              </DropdownMenu>
            ) : null}
          </View>
        );
      })}
      {props.trailing}
      {(() => {
        const review = dismissing();
        return review ? (
          <DismissReviewDialog
            testID={sub(props.testID, "dismiss-dialog")}
            review={review}
            busy={busy()}
            onCancel={() => dismissing.set(null)}
            onConfirm={(message) => void write({ reviewId: review.id, message }, "references.picker.preview.review.dismissFailed")}
          />
        ) : null;
      })()}
    </>
  );
}

export type ReferenceReviewsProps = {
  pull: NonNullable<RepositoryReferenceDetail["pull"]> | null;
  reference: RepositoryReference;
  reviewersControl?: JSX.Element;
  actions?: ReviewActionsTarget;
  sourceControlProvider?: SourceControlProviderDescriptor;
  sourceControlAuthEntry?: SourceControlAuthEntry;
  changeRequestDismissReview?: ChangeRequestDismissReview;
  newMutationKey?: () => string;
  testID?: string;
};

export function ReferenceReviews(props: ReferenceReviewsProps) {
  const target = () => (props.actions && props.reference.linked !== true && props.pull?.canDismissReviews === true ? props.actions : undefined);
  const viewerLogin = memo(() => {
    const context = target()?.context;
    const status = props.sourceControlAuthEntry?.status;
    if (!context || status?.status !== "connected") return null;
    const account = status.accounts.find((item) => item.id === context.accountId) ?? status.accounts.find((item) => item.current);
    return account?.user.username ?? null;
  });
  const entries = memo(() => (props.pull ? mergeReviewerEntries(props.pull) : []));
  const showsReviewers = memo(() => entries().length > 0 || Boolean(props.reviewersControl));
  const confirmedEmpty = () => {
    const pull = props.pull;
    return pull !== null && entries().length === 0 && (pull.reviews?.length === 0 || pull.reviewerStates?.length === 0);
  };
  const mode = memo(() => (props.sourceControlProvider ? reviewDismissMode(props.sourceControlProvider) : null));
  const canUndismiss = memo(() => (props.sourceControlProvider ? reviewUndismiss(props.sourceControlProvider) : false));

  return (
    <>
      {props.pull?.reviewDecision ? (
        <MetaRow label={t("references.picker.preview.review")}>
          <Text testID={sub(props.testID, "decision")}>{t(REVIEW_DECISION_KEYS[props.pull.reviewDecision])}</Text>
        </MetaRow>
      ) : null}
      {showsReviewers() ? (
        <MetaRow label={t("references.picker.preview.reviews")}>
          <View testID={sub(props.testID, "reviewers")} class="min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-1">
            {confirmedEmpty() ? <Text class="text-muted-foreground">{t("sourceBoard.meta.none")}</Text> : null}
            <ReviewerRows
              testID={props.testID}
              entries={entries()}
              mode={mode()}
              canUndismiss={canUndismiss()}
              viewerLogin={viewerLogin()}
              target={target()}
              reference={props.reference}
              trailing={props.reviewersControl}
              changeRequestDismissReview={props.changeRequestDismissReview}
              newMutationKey={props.newMutationKey}
            />
          </View>
        </MetaRow>
      ) : null}
    </>
  );
}
