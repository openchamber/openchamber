import { Text } from "nsh";

import { referenceNumberLabel, type ReferencePickerItem } from "@/components/references/referencePickerItems";
import type { RepositoryDiscussionReference, SourceControlReadContext } from "@/lib/api/types";
import type { IssueCloseReason } from "@/lib/source-control/mutation-writes";
import type { DiscussionCloseReason, SetStateInput, SourceControlCapabilities } from "@/lib/source-control/types";

import { t, type I18nKey } from "../lib/i18n";
import { DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon, type IconName } from "./icon";
import { descriptorOf, mutationKey, type SourceBoardRuntime } from "./source-board-model";

const DISCUSSION_CLOSE_REASONS = ["resolved", "outdated", "duplicate"] as const satisfies readonly DiscussionCloseReason[];
const DISCUSSION_CLOSE_KEYS = {
  resolved: "sourceBoard.discussion.closeResolved",
  outdated: "sourceBoard.discussion.closeOutdated",
  duplicate: "sourceBoard.discussion.closeDuplicate",
} as const satisfies Record<DiscussionCloseReason, I18nKey>;
const DISCUSSION_CLOSE_ICONS = {
  resolved: "chat-check",
  outdated: "chat-off",
  duplicate: "file-copy",
} as const satisfies Record<DiscussionCloseReason, IconName>;

export type SourceBoardStateMenuItemsProps = {
  item: ReferencePickerItem;
  context: SourceControlReadContext;
  writeAccess?: boolean;
  onChanged: () => void;
  runtime?: SourceBoardRuntime;
  capabilities?: SourceControlCapabilities | null;
  testID?: string;
};

function DiscussionStateMenuItems(props: {
  discussion: RepositoryDiscussionReference;
  context: SourceControlReadContext;
  onChanged: () => void;
  runtime?: SourceBoardRuntime;
  testID?: string;
}) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const { discussion, runtime } = props;
    const label = referenceNumberLabel(discussion, descriptorOf(runtime, discussion.provider));
    const change = async (input: { state: "closed"; reason: DiscussionCloseReason } | { state: "open" }) => {
      const { onChanged } = props;
      try {
        if (!runtime?.sourceControl) return;
        const base = {
          ...props.context,
          idempotencyKey: mutationKey(runtime),
          target: { project: { owner: discussion.sourceRepo.owner, name: discussion.sourceRepo.repo }, number: discussion.number },
        };
        await runtime.sourceControl.discussionSetState(input.state === "closed" ? { ...base, state: "closed", reason: input.reason } : { ...base, state: "open" });
        runtime.forgetLabelWrite?.(discussion);
        runtime.notify?.success(t(input.state === "closed" ? "sourceBoard.toast.closed" : "sourceBoard.toast.reopened", { reference: label }));
      } catch (error) {
        runtime?.notify?.error(t(input.state === "closed" ? "sourceBoard.toast.closeFailed" : "sourceBoard.toast.reopenFailed", { reference: label }), error instanceof Error ? error.message : String(error));
      } finally {
        onChanged();
      }
    };
    if (discussion.state !== "open") {
      return (
        <DropdownMenuItem testID={id("reopen")} onSelect={() => void change({ state: "open" })}>
          <Icon name="arrow-go-back" class="size-4 shrink-0 text-muted-foreground" />
          <Text>{t("sourceBoard.discussion.reopen")}</Text>
        </DropdownMenuItem>
      );
    }
    return (
      <>
        {DISCUSSION_CLOSE_REASONS.map((reason) => (
          <DropdownMenuItem testID={id(`close-${reason}`)} onSelect={() => void change({ state: "closed", reason })}>
            <Icon name={DISCUSSION_CLOSE_ICONS[reason]} class="size-4 shrink-0 text-muted-foreground" />
            <Text>{t(DISCUSSION_CLOSE_KEYS[reason])}</Text>
          </DropdownMenuItem>
        ))}
      </>
    );
  };
}

function ItemStateMenuItems(props: SourceBoardStateMenuItemsProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return () => {
    const { item, runtime } = props;
    const repositoryItem = item.source === "repository" && item.reference.kind !== "discussion" ? item.reference : null;
    if (!repositoryItem) return null;
    const descriptor = descriptorOf(runtime, repositoryItem.provider);
    const nextState: SetStateInput["state"] | null = repositoryItem.state === "merged" ? null : repositoryItem.state === "open" ? "closed" : "open";
    const openPull = repositoryItem.kind === "pull" && repositoryItem.state === "open" ? repositoryItem : null;
    const capabilities = openPull ? props.capabilities ?? null : null;
    const term = descriptor.terminology.changeRequest;
    const stateLabel = !nextState
      ? ""
      : repositoryItem.kind === "issue"
        ? t(nextState === "closed" ? "sourceBoard.actions.closeIssue" : "sourceBoard.actions.reopenIssue")
        : nextState === "closed"
          ? term === "mergeRequest"
            ? t("sourceBoard.actions.closePull.mergeRequest")
            : t("sourceBoard.actions.closePull.pullRequest")
          : term === "mergeRequest"
            ? t("sourceBoard.actions.reopenPull.mergeRequest")
            : t("sourceBoard.actions.reopenPull.pullRequest");
    const label = referenceNumberLabel(repositoryItem, descriptor);
    const target = { project: { owner: repositoryItem.sourceRepo.owner, name: repositoryItem.sourceRepo.repo }, number: repositoryItem.number };

    const changeState = async (reason?: IssueCloseReason) => {
      if (!nextState) return;
      const { onChanged } = props;
      try {
        if (!runtime?.sourceControl) return;
        const payload: SetStateInput = { ...props.context, idempotencyKey: mutationKey(runtime), target, state: nextState };
        if (repositoryItem.kind === "pull") await runtime.sourceControl.changeRequestSetState(payload);
        else await runtime.sourceControl.issueSetState(reason === undefined ? payload : { ...payload, reason });
        runtime.forgetLabelWrite?.(repositoryItem);
        runtime.notify?.success(t(nextState === "closed" ? "sourceBoard.toast.closed" : "sourceBoard.toast.reopened", { reference: label }));
      } catch (error) {
        runtime?.notify?.error(t(nextState === "closed" ? "sourceBoard.toast.closeFailed" : "sourceBoard.toast.reopenFailed", { reference: label }), error instanceof Error ? error.message : String(error));
      } finally {
        onChanged();
      }
    };

    const markDraft = async (draft: boolean) => {
      if (!openPull) return;
      const { onChanged } = props;
      try {
        if (!runtime?.sourceControl) return;
        const payload = { ...props.context, idempotencyKey: mutationKey(runtime), target };
        if (draft) await runtime.sourceControl.changeRequestDraft(payload);
        else await runtime.sourceControl.changeRequestReady(payload);
        runtime.notify?.success(t(draft ? "sourceBoard.toast.markedDraft" : "sourceBoard.toast.markedReady", { reference: label }));
      } catch (error) {
        runtime?.notify?.error(t(draft ? "sourceBoard.toast.markDraftFailed" : "sourceBoard.toast.markReadyFailed", { reference: label }), error instanceof Error ? error.message : String(error));
      } finally {
        onChanged();
      }
    };

    const asksCloseReason =
      props.writeAccess !== false &&
      repositoryItem.kind === "issue" &&
      nextState === "closed" &&
      descriptor.features.issueCloseReason &&
      descriptor.features.issueCloseReasonWrite;

    return (
      <>
        {openPull?.draft && capabilities?.draftChangeRequests ? (
          <DropdownMenuItem testID={id("mark-ready")} onSelect={() => void markDraft(false)}>
            <Icon name="git-pull-request" class="size-4 shrink-0 text-muted-foreground" />
            <Text>{t("sourceBoard.actions.markReady")}</Text>
          </DropdownMenuItem>
        ) : null}
        {openPull && !openPull.draft && capabilities?.draftConversion ? (
          <DropdownMenuItem testID={id("convert-draft")} onSelect={() => void markDraft(true)}>
            <Icon name="git-pr-draft" class="size-4 shrink-0 text-muted-foreground" />
            <Text>{t("sourceBoard.actions.convertToDraft")}</Text>
          </DropdownMenuItem>
        ) : null}
        {asksCloseReason ? (
          <>
            <DropdownMenuItem testID={id("close-completed")} onSelect={() => void changeState("completed")}>
              <Icon name="checkbox-circle" class="size-4 shrink-0 text-muted-foreground" />
              <Text>{t("sourceBoard.actions.closeIssueCompleted")}</Text>
            </DropdownMenuItem>
            <DropdownMenuItem testID={id("close-not-planned")} onSelect={() => void changeState("not_planned")}>
              <Icon name="close-circle" class="size-4 shrink-0 text-muted-foreground" />
              <Text>{t("sourceBoard.actions.closeIssueNotPlanned")}</Text>
            </DropdownMenuItem>
            <DropdownMenuItem testID={id("close-duplicate")} onSelect={() => void changeState("duplicate")}>
              <Icon name="file-copy" class="size-4 shrink-0 text-muted-foreground" />
              <Text>{t("sourceBoard.actions.closeIssueDuplicate")}</Text>
            </DropdownMenuItem>
          </>
        ) : null}
        {nextState && !asksCloseReason ? (
          <DropdownMenuItem testID={id("state")} onSelect={() => void changeState()}>
            <Icon
              name={nextState === "open" ? "arrow-go-back" : repositoryItem.kind === "pull" ? "git-close-pull-request" : "checkbox-circle"}
              class="size-4 shrink-0 text-muted-foreground"
            />
            <Text>{stateLabel}</Text>
          </DropdownMenuItem>
        ) : null}
      </>
    );
  };
}

export function SourceBoardStateMenuItems(props: SourceBoardStateMenuItemsProps) {
  return () => {
    const item = props.item;
    if (item.source === "repository" && item.reference.kind === "discussion") {
      return (
        <DiscussionStateMenuItems discussion={item.reference} context={props.context} onChanged={props.onChanged} runtime={props.runtime} testID={props.testID} />
      );
    }
    return <ItemStateMenuItems {...props} />;
  };
}
