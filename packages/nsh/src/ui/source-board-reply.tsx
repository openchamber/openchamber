import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { referenceNumberLabel } from "@/components/references/referencePickerItems";
import type {
  RepositoryReference,
  SourceControlAPI,
  SourceControlReadContext,
  TrackerDescriptor,
  TrackerItemSummary,
} from "@/lib/api/types";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { reviewLabelsOf } from "@/lib/source-control/reviewLabels";
import type { ChangeRequestVoteLabel, ReviewChangeRequestInput, ReviewVerdict } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ReferenceMarkdownEditor } from "./reference-markdown-editor";
import { SourceBoardVotes } from "./source-board-votes";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TrackerReply } from "./tracker-reply";
import type { TrackerReplyProps } from "./tracker-reply";

type Busy = "comment" | "thread" | "vote" | ReviewVerdict | null;

export type SourceBoardSourceControl = Pick<
  SourceControlAPI,
  "changeRequestComment" | "discussionComment" | "issueComment" | "changeRequestStartThread" | "changeRequestReview"
>;

export type SourceBoardReplyProps = {
  reference: RepositoryReference;
  context: SourceControlReadContext;
  onRefresh: () => void;
  voteLabels?: ChangeRequestVoteLabel[];
  onLatestRevision?: boolean;
  latestRevision?: string;
  sourceControl?: SourceBoardSourceControl;
  descriptor?: SourceControlProviderDescriptor;
  commentShortcut?: string;
  newMutationKey?: () => string;
  testID?: string;
};

export function SourceBoardReply(props: SourceBoardReplyProps) {
  const text = signal("");
  const busy = signal<Busy>(null);
  const votes = signal<Record<string, number>>({});
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const descriptor = () => props.descriptor ?? unknownProviderDescriptor(props.reference.provider);
  const review = () => reviewLabelsOf(descriptor(), { voteLabels: props.voteLabels });
  const canReview = () => descriptor().features.reviews;
  const label = () => referenceNumberLabel(props.reference, descriptor());
  const project = () => ({ owner: props.reference.sourceRepo.owner, name: props.reference.sourceRepo.repo });
  const openPull = () => {
    const reference = props.reference;
    return reference.kind === "pull" && reference.state === "open" ? reference : null;
  };
  const canStartThread = () => props.reference.kind === "pull" && descriptor().features.startThread;
  const body = () => (text().trim() ? text() : null);
  const mutationKey = () => props.newMutationKey?.() ?? crypto.randomUUID();

  const comment = async () => {
    const current = body();
    const { sourceControl: api, onRefresh } = props;
    const reference = label();
    if (!current || busy() || !api) return;
    busy.set("comment");
    try {
      const payload = { ...props.context, idempotencyKey: mutationKey(), target: { project: project(), number: props.reference.number }, body: current };
      if (props.reference.kind === "pull") await api.changeRequestComment(payload);
      else if (props.reference.kind === "discussion") await api.discussionComment(payload);
      else await api.issueComment(payload);
      text.set("");
      toast.success(t("sourceBoard.reply.toast.commented", { reference }));
      onRefresh();
    } catch (error) {
      toast.error(t("sourceBoard.reply.toast.commentFailed", { reference }), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      busy.set(null);
    }
  };

  const startThread = async () => {
    const current = body();
    const { sourceControl: api, onRefresh } = props;
    const reference = label();
    if (!current || busy() || !canStartThread() || !api) return;
    busy.set("thread");
    try {
      await api.changeRequestStartThread({ ...props.context, idempotencyKey: mutationKey(), target: { project: project(), number: props.reference.number }, body: current });
      text.set("");
      toast.success(t("sourceBoard.reply.toast.threadStarted", { reference }));
      onRefresh();
    } catch (error) {
      toast.error(t("sourceBoard.reply.toast.commentFailed", { reference }), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      busy.set(null);
    }
  };

  const sendVerdict = async (verdict: ReviewVerdict) => {
    const labels = review();
    const option = labels.model === "verdict" ? labels.labels[0]?.options.find((entry) => entry.verdict === verdict) : null;
    const pull = openPull();
    const current = body();
    const { sourceControl: api, onRefresh } = props;
    const reference = label();
    if (!pull || !canReview() || busy() || !option || (option.requiresBody && !current) || !api) return;
    busy.set(verdict);
    try {
      const input: ReviewChangeRequestInput = {
        ...props.context,
        idempotencyKey: mutationKey(),
        target: { project: project(), number: pull.number, headSha: pull.headSha },
        verdict,
      };
      if (current) input.body = current;
      const receipt = await api.changeRequestReview(input);
      const doneKey = verdict === "approve" ? "sourceBoard.reply.toast.approved" : "sourceBoard.reply.toast.changesRequested";
      if (current && !receipt.result.commented) {
        toast.warning(t(doneKey, { reference }), { description: t("sourceBoard.reply.toast.textNotPosted") });
      } else {
        text.set("");
        toast.success(t(doneKey, { reference }));
      }
      onRefresh();
    } catch (error) {
      toast.error(t("sourceBoard.reply.toast.reviewFailed", { reference }), { description: error instanceof Error ? error.message : String(error) });
      onRefresh();
    } finally {
      busy.set(null);
    }
  };

  const sendVotes = async () => {
    const pull = openPull();
    const current = body();
    const { sourceControl: api, onRefresh } = props;
    const reference = label();
    if (!pull || !canReview() || busy() || review().model !== "votes" || Object.keys(votes()).length === 0 || !api) return;
    busy.set("vote");
    try {
      const input: ReviewChangeRequestInput = {
        ...props.context,
        idempotencyKey: mutationKey(),
        target: { project: project(), number: pull.number, headSha: props.latestRevision ?? pull.headSha },
        votes: votes(),
      };
      if (current) input.body = current;
      const receipt = await api.changeRequestReview(input);
      votes.set({});
      if (current && !receipt.result.commented) {
        toast.warning(t("sourceBoard.vote.toast.voted", { reference }), { description: t("sourceBoard.reply.toast.textNotPosted") });
      } else {
        text.set("");
        toast.success(t("sourceBoard.vote.toast.voted", { reference }));
      }
      onRefresh();
    } catch (error) {
      toast.error(t("sourceBoard.vote.toast.failed", { reference }), { description: error instanceof Error ? error.message : String(error) });
      onRefresh();
    } finally {
      busy.set(null);
    }
  };

  const action = (
    key: string,
    kind: Busy,
    icon: IconName,
    labelText: string,
    tooltip: JSX.Element,
    onPress: () => void,
    disabled: () => boolean,
    variant: "outline" | "default" = "outline",
  ) => (
    <Tooltip side="top" sideOffset={6} content={tooltip}>
      <Button testID={part(key)} size="sm" variant={variant} onPress={onPress} disabled={disabled()} accessibilityLabel={labelText}>
        <Icon name={busy() === kind ? "loader-4" : icon} class={busy() === kind ? "size-3.5 animate-spin" : "size-3.5"} />
        <Text>{labelText}</Text>
      </Button>
    </Tooltip>
  );

  const votesPermitted = () => {
    const labels = review();
    return labels.model === "votes" && labels.labels.some((entry) => entry.permitted.length > 0);
  };
  const voting = () => Boolean(openPull()) && canReview() && review().model === "votes";
  const verdicts = () => Boolean(openPull()) && canReview() && review().model === "verdict";
  const latest = () => props.onLatestRevision ?? true;

  return (
    <View testID={props.testID} role="region" accessibilityLabel={t("sourceBoard.reply.label")} class="flex-col gap-2 border-t border-edge pt-4">
      <ReferenceMarkdownEditor
        value={text()}
        onChange={(value: string) => text.set(value)}
        onSubmit={() => void comment()}
        onCancel={() => undefined}
        placeholder={t("sourceBoard.reply.placeholder")}
        disabled={busy() !== null}
        field
        accessibilityLabel={t("sourceBoard.reply.label")}
        testID={part("editor")}
      />
      {voting() ? (
        latest() ? (
          (() => {
            const current = review();
            return current.model === "votes" ? <SourceBoardVotes labels={current.labels} votes={votes()} onChange={(next: Record<string, number>) => votes.set(next)} disabled={busy() !== null} /> : null;
          })()
        ) : (
          <Text testID={part("older-revision")} class="text-[12.5px] leading-[18px] text-muted-foreground">{t("sourceBoard.vote.olderRevision")}</Text>
        )
      ) : null}
      <View testID={part("actions")} class="flex-row flex-wrap items-center justify-end gap-2">
        {voting() && latest() && votesPermitted()
          ? action("send-votes", "vote", "check", t("sourceBoard.vote.send"), <Text>{t("contextTooltips.tracker.sendVotes")}</Text>, () => void sendVotes(), () => busy() !== null || Object.keys(votes()).length === 0)
          : null}
        {verdicts() ? (
          <>
            {action("request-changes", "request-changes", "file-edit", t("sourceBoard.reply.requestChanges"), <Text>{t("sourceBoard.reply.requestChangesHint")}</Text>, () => void sendVerdict("request-changes"), () => busy() !== null || !body())}
            {action("approve", "approve", "check", t("sourceBoard.reply.approve"), <Text>{t("contextTooltips.tracker.approve")}</Text>, () => void sendVerdict("approve"), () => busy() !== null)}
          </>
        ) : null}
        {canStartThread()
          ? action("start-thread", "thread", "chat-thread", t("sourceBoard.reply.startThread"), <Text>{t("sourceBoard.reply.startThreadHint")}</Text>, () => void startThread(), () => busy() !== null || !body())
          : null}
        {action(
          "comment",
          "comment",
          "chat-1",
          t("sourceBoard.reply.comment"),
          <TooltipLabelWithShortcut label={t("sourceBoard.reply.comment")} shortcut={props.commentShortcut} />,
          () => void comment(),
          () => busy() !== null || !body(),
          "default",
        )}
      </View>
    </View>
  );
}

export type SourceBoardTrackerReplyProps = Omit<TrackerReplyProps, "item"> & {
  item: TrackerItemSummary;
  descriptor: TrackerDescriptor;
};

export function SourceBoardTrackerReply(props: SourceBoardTrackerReplyProps) {
  return () => (props.descriptor.capabilities.comments ? <TrackerReply
    item={props.item} onRefresh={props.onRefresh} account={props.account} commentCreate={props.commentCreate}
    drafts={props.drafts} shortcut={props.shortcut} testID={props.testID}
  /> : null);
}
