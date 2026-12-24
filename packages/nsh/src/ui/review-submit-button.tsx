import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Popover } from "nsh/base";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { reviewLabelsOf } from "@/lib/source-control/reviewLabels";
import type { ChangeRequestVoteLabel, ReviewVerdict, SourceControlProvider } from "@/lib/source-control/types";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { DROPDOWN_MENU_POPUP_CLASS, DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { SourceBoardVotes } from "./source-board-votes";
import { Spinner } from "./spinner";
import { Textarea } from "./textarea";
import { Tooltip } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";
import { t } from "../lib/i18n";
import { select } from "../state/bind";

type Busy = ReviewVerdict | "votes" | "discard" | null;

export type ReviewSubmitFormProps = {
  review: ChangeRequestReview;
  provider: SourceControlProvider;
  voteLabels?: ChangeRequestVoteLabel[];
  onDone: () => void;
  testID?: string;
};

export type ReviewSubmitButtonProps = {
  review: ChangeRequestReview;
  provider: SourceControlProvider;
  voteLabels?: ChangeRequestVoteLabel[];
  class?: string;
  labelClass?: string;
  testID?: string;
};

const POPUP_CLASS = `${DROPDOWN_MENU_POPUP_CLASS.replace("p-1", "p-3")} w-[544px]`;
const META = "text-[12.5px] leading-[18px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px]";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const draftCount = (review: ChangeRequestReview) => review.state?.draft?.comments.length ?? 0;

const descriptorOf = (props: Pick<ReviewSubmitFormProps, "provider">) => {
  const registered = select(useSourceControlProviderRegistry, (state) => state.byId);
  return () => registered().get(props.provider) ?? unknownProviderDescriptor(props.provider);
};

export function ReviewSubmitForm(props: ReviewSubmitFormProps) {
  const descriptor = descriptorOf(props);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const buttonClass = () => (isMobile() ? "min-w-0 px-1.5" : undefined);
  const confirmation = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part(props.testID, "confirm"));
  const text = signal("");
  const busy = signal<Busy>(null);
  const votes = signal<Record<string, number>>({});
  const count = () => draftCount(props.review);
  const body = () => (text().trim() ? text() : undefined);
  const labels = () => reviewLabelsOf(descriptor(), { voteLabels: props.voteLabels });
  const canJudge = () => !props.review.state?.viewerIsAuthor || descriptor().features.authorCanReview;
  const canSubmit = () => descriptor().features.reviews;

  const send = async (kind: ReviewVerdict | "votes") => {
    if (busy() || !canSubmit()) return;
    const { review, onDone } = props;
    busy.set(kind);
    const message = body();
    const sent = await review.submit(kind === "votes" ? { votes: votes(), publishDrafts: true, body: message } : { verdict: kind, body: message });
    busy.set(null);
    if (sent) onDone();
  };

  const discard = async () => {
    const { review, onDone } = props;
    if (busy() || !review.canWrite) return;
    const drafts = count();
    const confirmed = await confirmation.confirm({
      title: t("review.discard.title"),
      message: t(drafts === 1 ? "review.discard.message.one" : "review.discard.message.other", { count: drafts }),
      action: t("review.discard.action"),
      destructive: true,
    });
    if (!confirmed) return;
    busy.set("discard");
    const discarded = await review.discard();
    busy.set(null);
    if (discarded) onDone();
  };

  const sendLabel = () => (count() > 1 ? t("review.submit.send.other", { count: count() }) : t("review.submit.send.one"));
  const busyIcon = (kind: Busy) => (busy() === kind ? <Spinner class="size-3.5" /> : null);
  const withBusy = (kind: Busy, label: string): JSX.Element => (
    <>
      {busyIcon(kind)}
      <Text>{label}</Text>
    </>
  );

  return (
    <View testID={props.testID} class="flex-col gap-2">
      {canSubmit() ? (
        <Textarea
          testID={part(props.testID, "body")}
          value={text()}
          onChange={(next) => text.set(next)}
          autoFocus
          placeholder={t("review.submit.placeholder")}
          accessibilityLabel={t("review.submit.placeholder")}
          disabled={busy() !== null}
        />
      ) : null}
      {(() => {
        const current = labels();
        return canSubmit() && current.model === "votes" && canJudge() ? (
          <SourceBoardVotes labels={current.labels} votes={votes()} onChange={(next: Record<string, number>) => votes.set(next)} disabled={busy() !== null} />
        ) : null;
      })()}
      {count() > 0 ? (
        <View class="flex-row items-center gap-2">
          {canSubmit() ? (
            <Text testID={part(props.testID, "hint")} class={`min-w-0 flex-1 ${META} text-muted-foreground`}>
              {t(count() === 1 ? "review.submit.hint.one" : "review.submit.hint.other")}
            </Text>
          ) : (
            <View class="min-w-0 flex-1" />
          )}
          {isMobile() && props.review.canWrite ? (
            <Tooltip triggerClass="shrink-0 flex-row" sideOffset={6} content={<Text>{t("review.discard.button")}</Text>}>
              <Button
                testID={part(props.testID, "discard")}
                size="icon"
                variant="ghost"
                class="size-8 shrink-0 text-muted-foreground"
                disabled={busy() !== null}
                accessibilityLabel={t("review.discard.button")}
                onPress={() => void discard()}
              >
                {busy() === "discard" ? <Spinner class="size-4" /> : <Icon name="delete-bin" class="size-4" />}
              </Button>
            </Tooltip>
          ) : null}
        </View>
      ) : null}
      {props.review.readFailed ? (
        <Text testID={part(props.testID, "read-failed")} class={`${META} text-status-warning`}>
          {t("review.submit.readFailed")}
        </Text>
      ) : null}
      {props.review.state?.truncated ? (
        <Text testID={part(props.testID, "truncated")} class={`${META} text-muted-foreground`}>
          {t("review.submit.truncated")}
        </Text>
      ) : null}
      <View class="flex-row flex-wrap items-center justify-end gap-2">
        {count() > 0 && !isMobile() && props.review.canWrite ? (
          <Button
            testID={part(props.testID, "discard")}
            size="sm"
            variant="ghost"
            class="me-auto text-muted-foreground"
            disabled={busy() !== null}
            onPress={() => void discard()}
          >
            {withBusy("discard", t("review.discard.button"))}
          </Button>
        ) : null}
        {labels().model === "verdict" && canJudge() && canSubmit() ? (
          <>
            <Tooltip triggerClass="min-w-0 flex-row" sideOffset={6} content={<Text>{t("sourceBoard.reply.requestChangesHint")}</Text>}>
              <Button
                testID={part(props.testID, "request-changes")}
                size="sm"
                variant="outline"
                class={buttonClass()}
                disabled={busy() !== null || !body()}
                onPress={() => void send("request-changes")}
              >
                {withBusy("request-changes", t("sourceBoard.reply.requestChanges"))}
              </Button>
            </Tooltip>
            <Button
              testID={part(props.testID, "approve")}
              size="sm"
              variant="outline"
              class={buttonClass()}
              disabled={busy() !== null}
              onPress={() => void send("approve")}
            >
              {withBusy("approve", t("sourceBoard.reply.approve"))}
            </Button>
          </>
        ) : null}
        {canSubmit() && labels().model === "votes" ? (
          <Button
            testID={part(props.testID, "send")}
            size="sm"
            disabled={busy() !== null || (Object.keys(votes()).length === 0 && !body() && count() === 0)}
            onPress={() => void send("votes")}
          >
            {withBusy("votes", sendLabel())}
          </Button>
        ) : canSubmit() ? (
          <Button
            testID={part(props.testID, "send")}
            size="sm"
            class={buttonClass()}
            disabled={busy() !== null || (!body() && count() === 0)}
            onPress={() => void send("comment")}
          >
            {withBusy("comment", sendLabel())}
          </Button>
        ) : null}
      </View>
      {confirmation.dialog}
    </View>
  );
}

export function ReviewSubmitButton(props: ReviewSubmitButtonProps) {
  const descriptor = descriptorOf(props);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const open = signal(false);
  const count = () => draftCount(props.review);
  const label = () => (count() > 0 ? t("review.submit.buttonWithCount", { count: count() }) : t("review.submit.button"));
  const form = () => (
    <ReviewSubmitForm
      testID={part(props.testID, "form")}
      review={props.review}
      provider={props.provider}
      voteLabels={props.voteLabels}
      onDone={() => open.set(false)}
    />
  );
  return () => {
    if (!descriptor().features.reviews && !props.review.readFailed && (count() === 0 || !props.review.canWrite)) return null;
    if (isMobile()) {
      return (
        <>
          <Button
            testID={props.testID}
            variant="outline"
            class={cx("shrink-0", props.class)}
            accessibilityLabel={label()}
            onPress={() => open.set(true)}
          >
            <Icon name="search-eye" class="size-4" />
            <Text>{label()}</Text>
          </Button>
          <MobileOverlayPanel open={open()} onClose={() => open.set(false)} title={t("review.submit.button")}>
            <View class="p-3">{form()}</View>
          </MobileOverlayPanel>
        </>
      );
    }
    return (
      <Popover
        open={open()}
        onOpenChange={({ open: next }) => {
          if (!next || !takesTooltipPress()) open.set(next);
        }}
        placement="bottom"
        align="end"
        offset={4}
        margin={16}
        accessibilityLabel={t("review.submit.button")}
        popupClass={POPUP_CLASS}
        popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
        popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
        trigger={
          <Tooltip triggerClass="shrink-0 flex-row" side="bottom" sideOffset={6} content={<Text>{t("contextTooltips.diff.reviewSubmit")}</Text>}>
            <Button testID={props.testID} size="sm" class={cx("h-7 shrink-0 gap-1.5 px-2", props.class)} accessibilityLabel={label()}>
              <Icon name="search-eye" class="size-4" />
              <Text class={cx("text-[13.5px] leading-[20px]", count() === 0 && props.labelClass)}>{label()}</Text>
            </Button>
          </Tooltip>
        }
      >
        <View testID={part(props.testID, "popup")}>{form()}</View>
      </Popover>
    );
  };
}
