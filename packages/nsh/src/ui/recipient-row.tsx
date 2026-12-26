import { Clipboard, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { SharePageGroup, ShareRecipient } from "@/lib/share-pages/api";

import { t } from "../lib/i18n";
import { OpenChamberBadge } from "./account-badges";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import type { ConfirmRequest } from "./confirm-dialog";
import { ContactChoice } from "./contact-choice";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type RowRecipient = Pick<ShareRecipient, "recipientId" | "label" | "delivery" | "email" | "status" | "link" | "pin" | "opens" | "error" | "expiresAt">
  & Partial<Pick<ShareRecipient, "answeredAt" | "answerSummary">>;

type StatusLook = { icon: IconName | null; text: string; tone?: string };

type RecipientWork = (sessionId: string, callId: string, recipientId: string) => Promise<SharePageGroup | null>;

export type RecipientRowProps = {
  sessionId: string;
  callId: string;
  recipient: RowRecipient;
  documentReady: boolean;
  dismissable?: boolean;
  onGroup: (group: SharePageGroup) => void;
  reload: () => void | Promise<void>;
  onTurnedOff: (error?: Error) => void;
  children?: JSX.Element;
  now?: number;
  formatMoment?: (at: number, now: number) => { time: string; sameDay: boolean };
  formatTimeLeft?: (expiresAt: number, now: number) => string | null;
  cancelSharePageRecipient?: RecipientWork;
  dismissSharePageRecipient?: RecipientWork;
  resendSharePageRecipient?: RecipientWork;
  isSharingTurnedOff?: (error: Error) => boolean;
  testID?: string;
};

const plainMoment = (at: number) => ({ time: String(at), sameDay: false });

function recipientLook(recipient: RowRecipient, now: number, formatMoment: (at: number, now: number) => { time: string; sameDay: boolean }): StatusLook {
  const account = recipient.delivery === "account";
  switch (recipient.status) {
    case "draft":
      return { icon: "edit", text: t("chat.sharePage.status.draft") };
    case "preparing":
      return { icon: null, text: account ? t("chat.sharePage.status.sending") : t("chat.sharePage.status.preparing") };
    case "confirm":
    case "no-account":
      return { icon: "time", text: t("chat.sharePage.status.waitingForYou"), tone: "text-status-warning" };
    case "open": {
      const opened = recipient.opens.length ? Math.max(...recipient.opens) : null;
      if (opened === null) return account ? { icon: "check", text: t("chat.sharePage.status.delivered") } : { icon: "time", text: t("chat.sharePage.status.notOpened") };
      const { time, sameDay } = formatMoment(opened, now);
      return { icon: "eye", text: sameDay ? t("chat.sharePage.status.openedAt", { time }) : t("chat.sharePage.status.openedOn", { date: time }) };
    }
    case "answered": {
      const tone = "text-status-success";
      const answeredAt = recipient.answeredAt ?? null;
      if (answeredAt === null) return { icon: "checkbox-circle", text: t("chat.sharePage.status.answered"), tone };
      const { time, sameDay } = formatMoment(answeredAt, now);
      return { icon: "checkbox-circle", text: sameDay ? t("chat.sharePage.status.answeredAt", { time }) : t("chat.sharePage.status.answeredOn", { date: time }), tone };
    }
    case "locked":
      return { icon: "lock", text: t("chat.sharePage.status.locked"), tone: "text-status-error" };
    case "expired":
      return { icon: "time", text: t("chat.sharePage.status.expired") };
    case "cancelled":
      return { icon: "close-circle", text: account ? t("chat.sharePage.status.withdrawn") : t("chat.sharePage.status.cancelled") };
    case "failed":
      return { icon: "error-warning", text: account ? t("chat.sharePage.status.sendFailed") : t("chat.sharePage.status.failed"), tone: "text-status-error" };
  }
}

const RESENDABLE = new Set<RowRecipient["status"]>(["open", "locked", "expired", "failed"]);
const CANCELLABLE = new Set<RowRecipient["status"]>(["open", "locked", "failed", "confirm", "no-account"]);

const unavailable: RecipientWork = () => Promise.reject(new Error(t("chat.sharePage.resendFailed")));

export function RecipientRow(props: RecipientRowProps) {
  const { confirm, dialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);
  const busy = signal(false);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const now = () => props.now ?? Date.now();
  const account = () => props.recipient.delivery === "account";

  const run = async (work: () => Promise<SharePageGroup | null>, failure: string) => {
    busy.set(true);
    try {
      const next = await work();
      if (next) props.onGroup(next);
      else await props.reload();
      return next;
    } catch (error) {
      if (error instanceof Error && props.isSharingTurnedOff?.(error)) props.onTurnedOff(error);
      else toast.error(failure, { description: error instanceof Error ? error.message : String(error) });
      return null;
    } finally {
      busy.set(false);
    }
  };

  const cancel = async () => {
    const { label, recipientId } = props.recipient;
    const request: ConfirmRequest = account() ? {
      title: t("chat.sharePage.account.cancelConfirm.title", { label }),
      message: t("chat.sharePage.account.cancelConfirm.message", { label }),
      action: t("chat.sharePage.account.cancel"),
      decline: t("chat.sharePage.account.cancelConfirm.keep"),
      destructive: true,
    } : {
      title: t("chat.sharePage.cancelConfirm.title", { label }),
      message: t("chat.sharePage.cancelConfirm.message", { label }),
      action: t("chat.sharePage.cancel"),
      decline: t("chat.sharePage.cancelConfirm.keep"),
      destructive: true,
    };
    if (await confirm(request)) {
      await run(() => (props.cancelSharePageRecipient ?? unavailable)(props.sessionId, props.callId, recipientId), t("chat.sharePage.cancelFailed"));
    }
  };

  const dismiss = () => run(
    () => (props.dismissSharePageRecipient ?? unavailable)(props.sessionId, props.callId, props.recipient.recipientId),
    t("chat.sharePage.dismissFailed"),
  );

  const resend = async () => {
    const { label, recipientId, status } = props.recipient;
    if (status === "open" || status === "locked") {
      const confirmed = await confirm(account() ? {
        title: t("chat.sharePage.account.resendConfirm.title", { label }),
        message: t("chat.sharePage.account.resendConfirm.message"),
        action: t("chat.sharePage.account.resend"),
        decline: t("chat.sharePage.account.cancelConfirm.keep"),
      } : {
        title: t("chat.sharePage.resendConfirm.title", { label }),
        message: t("chat.sharePage.resendConfirm.message"),
        action: t("chat.sharePage.resend"),
        decline: t("chat.sharePage.resendConfirm.keep"),
      });
      if (!confirmed) return;
    }
    const next = await run(() => (props.resendSharePageRecipient ?? unavailable)(props.sessionId, props.callId, recipientId), t("chat.sharePage.resendFailed"));
    const resent = next?.recipients.find((entry) => entry.recipientId === recipientId);
    if (!resent) return;
    if (resent.status === "confirm" || resent.status === "no-account") return;
    if (resent.delivery === "account" ? resent.status === "open" : Boolean(resent.link && resent.pin)) {
      toast.success(resent.delivery === "account" ? t("chat.sharePage.account.resent", { label }) : t("chat.sharePage.resent", { label }));
    } else toast.error(t("chat.sharePage.resendFailed"), { description: resent.error ?? undefined });
  };

  return () => {
    const recipient = props.recipient;
    const isAccount = recipient.delivery === "account";
    const look = recipientLook(recipient, now(), props.formatMoment ?? plainMoment);
    const timeLeft = recipient.status === "open" && recipient.expiresAt !== null ? props.formatTimeLeft?.(recipient.expiresAt, now()) ?? null : null;
    const canResend = props.documentReady && RESENDABLE.has(recipient.status);
    const canCancel = CANCELLABLE.has(recipient.status);
    const canDismiss = props.dismissable === true && recipient.status === "expired";
    return (
      <View testID={props.testID} class="min-w-0">
        <View class="min-w-0 flex-row items-center gap-2 text-[13px] leading-[19.5px]">
          <View class="min-w-0 max-w-[55%] shrink-0 flex-row items-center gap-1.5">
            <Text
              testID={id("label")}
              class="min-w-0 shrink truncate font-medium text-foreground"
              tooltip={recipient.email ? <TooltipContent><Text>{recipient.email}</Text></TooltipContent> : undefined}
            >
              {recipient.label}
            </Text>
            {isAccount && recipient.email && recipient.email !== recipient.label ? (
              <Text class="min-w-0 shrink truncate text-muted-foreground" style={{ direction: "ltr" }}>{recipient.email}</Text>
            ) : null}
            {isAccount ? <OpenChamberBadge parentText="13px" /> : null}
          </View>
          <View testID={id("status")} class={`min-w-0 flex-1 flex-row items-center gap-1 text-muted-foreground ${look.tone ?? ""}`}>
            {() => (recipient.status === "preparing" || busy() ? (
              <Spinner class="size-3 shrink-0" />
            ) : look.icon ? <Icon name={look.icon} class="size-3.5 shrink-0" /> : null)}
            <Text class="min-w-0 shrink truncate">
              {look.text}
              {timeLeft ? <Text class="text-muted-foreground">{` · ${t("chat.sharePage.expires", { time: timeLeft })}`}</Text> : null}
            </Text>
          </View>
          {canResend || canCancel || canDismiss ? (
            <DropdownMenu
              align="end"
              trigger={(
                <Button
                  testID={id("actions")}
                  size="xs"
                  variant="ghost"
                  class="shrink-0 pointer-coarse:size-9"
                  disabled={busy()}
                  accessibilityLabel={t("chat.sharePage.recipientActions", { label: recipient.label })}
                >
                  <Icon name="more" class="size-3.5" />
                </Button>
              )}
            >
              {canResend ? (
                <DropdownMenuItem
                  testID={id("resend")}
                  icon="send-plane"
                  label={isAccount ? t("chat.sharePage.account.resend") : t("chat.sharePage.resend")}
                  onSelect={() => { void resend(); }}
                />
              ) : null}
              {canDismiss ? (
                <DropdownMenuItem testID={id("dismiss")} icon="close-circle" label={t("chat.sharePage.dismiss")} onSelect={() => { void dismiss(); }} />
              ) : null}
              {canCancel ? (
                <DropdownMenuItem
                  testID={id("cancel")}
                  variant="destructive"
                  icon="close-circle"
                  label={isAccount ? t("chat.sharePage.account.cancel") : t("chat.sharePage.cancel")}
                  onSelect={() => { void cancel(); }}
                />
              ) : null}
            </DropdownMenu>
          ) : null}
        </View>
        {recipient.status === "answered" && recipient.answerSummary ? (
          <Text testID={id("summary")} class="mt-0.5 line-clamp-4 whitespace-pre-line text-start text-[13px] leading-[19.5px] text-foreground">{recipient.answerSummary}</Text>
        ) : null}
        {recipient.status === "failed" && recipient.error ? (
          <Text testID={id("error")} class="mt-0.5 text-[13px] leading-[19.5px] text-muted-foreground">{recipient.error}</Text>
        ) : null}
        {recipient.status === "open" && recipient.link && recipient.pin ? (
          <View class="mt-1.5 flex-row flex-wrap items-center gap-1.5">
            <CopyButton testID={id("copy-link")} icon="link" label={t("chat.sharePage.copyLink")} value={recipient.link} />
            <CopyButton testID={id("copy-pin")} icon="key" label={t("chat.sharePage.copyPin")} value={recipient.pin} />
          </View>
        ) : null}
        {recipient.status === "confirm" || recipient.status === "no-account" ? (
          <ContactChoice sessionId={props.sessionId} callId={props.callId} recipient={recipient} onGroup={props.onGroup} onTurnedOff={props.onTurnedOff} />
        ) : null}
        {props.children ?? null}
        {dialog}
      </View>
    );
  };
}

function CopyButton(props: { icon: IconName; label: string; value: string; testID?: string }) {
  const copied = signal(false);
  effect(() => {
    if (!copied()) return;
    const timer = setTimeout(() => copied.set(false), 1500);
    return () => clearTimeout(timer);
  });
  const copy = async () => {
    const result = await Clipboard.writeText(props.value);
    if (result === "failed") toast.error(t("chat.sharePage.copyFailed"));
    else copied.set(true);
  };
  return (
    <Button testID={props.testID} size="sm" variant="outline" class="pointer-coarse:h-9" accessibilityLabel={props.label} onPress={() => { void copy(); }}>
      <Icon name={copied() ? "check" : props.icon} class="size-3.5" />
      <Text>{props.label}</Text>
    </Button>
  );
}
