import { effect, signal, Text, untracked, View, WebView, windowSize } from "nsh";
import type { JSX, WebViewRef } from "nsh";

import { sharePageQuestions } from "@/components/chat/sharePages/questions";
import type { SharedPage } from "@/components/chat/sharePages/shareDocument";
import type { ToolPart } from "@/lib/opencode/model";
import type { SharePageGroup, SharePlanStep, ShareRecipient } from "@/lib/share-pages/api";
import { SHARE_VIEWER_SOURCE, shareSubmitMessageSchema } from "@/share-document/protocol";
import type { ViewerMessage } from "@/share-document/protocol";

import { locale, t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { RecipientRow } from "./recipient-row";
import { Spinner } from "./spinner";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type SharePageGroupState = {
  readonly group: SharePageGroup | null;
  readonly error: string | null;
  readonly missing: boolean;
  readonly turnedOff: boolean;
  readonly sentBeforeTurnedOff: boolean;
  reload: () => Promise<void>;
  accept: (group: SharePageGroup) => void;
  turnOff: (error?: Error) => void;
};

export type SharedPageCardProps = {
  part: ToolPart;
  page: SharedPage;
  plainPage: JSX.Element;
  available?: boolean;
  sharePageGroup?: SharePageGroupState;
  renderedPageHtml?: string | null;
  uploadDocument?: (html: string | null) => Promise<SharePageGroup>;
  sendSharePageMessage?: (sessionId: string, callId: string, text: string) => Promise<SharePageGroup>;
  fetchSharePagePreview?: (sessionId: string, callId: string) => Promise<string>;
  isSharingTurnedOff?: (error: Error) => boolean;
  pageBelow?: "page" | "block" | undefined;
  testID?: string;
};

const MAX_MESSAGE_LENGTH = 20_000;

const IDLE_GROUP: SharePageGroupState = {
  group: null,
  error: null,
  missing: false,
  turnedOff: false,
  sentBeforeTurnedOff: false,
  reload: async () => undefined,
  accept: () => undefined,
  turnOff: () => undefined,
};

const unavailable = (): Promise<never> => Promise.reject(new Error(t("chat.sharePage.loadFailed")));

type Shared = {
  props: SharedPageCardProps;
  state: () => SharePageGroupState;
  turnedOff: (error: Error) => boolean;
  id: (part: string) => string | undefined;
};

function MessageDraft(props: { shared: Shared; group: SharePageGroup; children: JSX.Element }) {
  const { shared } = props;
  const text = signal(props.group.message ?? "");
  const busy = signal(false);
  const send = async () => {
    busy.set(true);
    const { part } = shared.props;
    try {
      const send = shared.props.sendSharePageMessage ?? unavailable;
      shared.state().accept(await send(part.sessionID, part.callID, text().trim()));
    } catch (error) {
      if (error instanceof Error && shared.turnedOff(error)) shared.state().turnOff(error);
      else toast.error(t("chat.sharePage.message.sendFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      busy.set(false);
    }
  };
  return [
    <Textarea
      testID={shared.id("message")}
      class="mt-2"
      rows={4}
      value={text()}
      disabled={busy()}
      accessibilityLabel={t("chat.sharePage.message.label")}
      onChange={(value) => text.set(value.slice(0, MAX_MESSAGE_LENGTH))}
    />,
    props.children,
    <View class="mt-2.5 flex-row items-center gap-2">
      <Button testID={shared.id("send")} size="sm" disabled={busy() || !text().trim()} accessibilityLabel={t("chat.sharePage.message.send")} onPress={() => { void send(); }}>
        {busy() ? <Spinner class="size-3.5" /> : <Icon name="send-plane" class="size-3.5" />}
        <Text>{t("chat.sharePage.message.send")}</Text>
      </Button>
      <Text class="text-[13px] leading-[19.5px] text-muted-foreground">{t("chat.sharePage.message.draftNote")}</Text>
    </View>,
  ];
}

function PlanStepRow(props: { step: SharePlanStep; index: number; testID?: string }) {
  const open = signal(false);
  const line = () => [
    <Text class="shrink-0 tabular-nums text-muted-foreground">{`${props.index + 1}.`}</Text>,
    <Text class="min-w-0 shrink truncate text-start">{props.step.title}</Text>,
  ];
  return () => (props.step.detail ? (
    <View testID={props.testID} class="min-w-0">
      <View
        role="button"
        accessibilityState={{ expanded: open() }}
        class="min-w-0 flex-row items-center gap-2"
        onPress={() => open.set(!open())}
      >
        {line()}
        <Icon name="arrow-down-s" class={cx("size-3.5 shrink-0 text-muted-foreground transition-transform", open() && "rotate-180")} />
      </View>
      {open() ? (
        <Text class="ms-5 mt-0.5 line-clamp-6 whitespace-pre-wrap text-start text-muted-foreground">{props.step.detail}</Text>
      ) : null}
    </View>
  ) : (
    <View testID={props.testID} class="min-w-0 flex-row gap-2">{line()}</View>
  ));
}

function PlanPreview(props: { steps: SharePlanStep[]; testID?: string }) {
  return (
    <View testID={props.testID} role="list" class="mt-1.5 gap-0.5 text-[13px] leading-[19.5px] text-foreground">
      {props.steps.map((step, index) => <PlanStepRow step={step} index={index} testID={props.testID ? `${props.testID}-${index}` : undefined} />)}
    </View>
  );
}

function SharedPageSummary(props: { page: SharedPage; summary: string | null; testID?: string }) {
  return () => {
    const source = props.page.ui;
    if (source) {
      const questions = sharePageQuestions(source);
      if (!questions.length) return null;
      return (
        <View testID={props.testID} role="list" class="mt-1.5 gap-0.5 text-[13px] leading-[19.5px] text-foreground">
          {questions.map((question) => (
            <View class="min-w-0 flex-row gap-2">
              <Text accessibilityElementsHidden class="text-muted-foreground">•</Text>
              <Text class="min-w-0 shrink text-start">{question}</Text>
            </View>
          ))}
        </View>
      );
    }
    return props.summary ? <Text testID={props.testID} class="mt-1 text-[14px] leading-[20px] text-muted-foreground">{props.summary}</Text> : null;
  };
}

function DocumentUpload(props: { shared: Shared }) {
  const { shared } = props;
  const failed = signal<string | null>(null);
  const attempt = signal(0);
  let started = -1;
  effect(() => {
    const html = shared.props.renderedPageHtml === undefined ? shared.props.page.html : shared.props.renderedPageHtml;
    const current = attempt();
    if (failed() !== null || html === null || started === current) return;
    started = current;
    untracked(() => {
      const upload = shared.props.uploadDocument ?? unavailable;
      upload(html).then(
        (group) => shared.state().accept(group),
        (error) => {
          const reason = error instanceof Error ? error : new Error(String(error));
          if (shared.turnedOff(reason)) shared.state().turnOff(reason);
          else failed.set(reason.message);
        },
      );
    });
  });
  return () => (
    <View testID={shared.id("upload")} class="mt-2 min-w-0 flex-row items-center gap-2 text-[13px] leading-[19.5px] text-muted-foreground">
      {failed() === null ? [
        <Spinner class="size-3.5" />,
        <View class="flex-row items-center">
          <Text>{t("chat.sharePage.preparing")}</Text>
          <BusyDots />
        </View>,
      ] : [
        <Icon name="error-warning" class="size-3.5 shrink-0 text-status-error" />,
        <Text
          class="min-w-0 shrink truncate text-status-error"
          tooltip={<TooltipContent><Text>{failed() ?? ""}</Text></TooltipContent>}
        >
          {t("chat.sharePage.prepareFailed")}
        </Text>,
        <Button
          testID={shared.id("upload-retry")}
          size="xs"
          variant="ghost"
          label={t("chat.sharePage.retry")}
          onPress={() => {
            failed.set(null);
            attempt.set(attempt() + 1);
          }}
        />,
      ]}
    </View>
  );
}

function CardRecipientRow(props: { shared: Shared; group: SharePageGroup; recipient: ShareRecipient }) {
  const { shared } = props;
  const retrying = signal(false);
  const retry = () => {
    retrying.set(true);
    const upload = shared.props.uploadDocument ?? unavailable;
    upload(null).then(
      (next) => {
        retrying.set(false);
        shared.state().accept(next);
      },
      (error) => {
        retrying.set(false);
        const reason = error instanceof Error ? error : new Error(String(error));
        if (shared.turnedOff(reason)) shared.state().turnOff(reason);
        else toast.error(t("chat.sharePage.prepareFailed"), { description: reason.message });
      },
    );
  };
  return () => {
    const { group, recipient } = props;
    return (
      <RecipientRow
        testID={shared.id(`recipient-${recipient.recipientId}`)}
        sessionId={shared.props.part.sessionID}
        callId={shared.props.part.callID}
        recipient={{ ...recipient, expiresAt: recipient.expiresAt ?? group.expiresAt }}
        documentReady={group.documentState === "ready"}
        onGroup={(next: SharePageGroup) => shared.state().accept(next)}
        reload={() => shared.state().reload()}
        onTurnedOff={(error?: Error) => shared.state().turnOff(error)}
      >
        {recipient.status === "failed" && group.documentState === "ready" ? (
          <View class="mt-1.5 flex-row items-center gap-1.5">
            <Button
              testID={shared.id(`recipient-${recipient.recipientId}-retry`)}
              size="sm"
              variant="outline"
              disabled={retrying()}
              accessibilityLabel={t("chat.sharePage.retry")}
              onPress={retry}
            >
              {retrying() ? <Spinner class="size-3.5" /> : <Icon name="restart" class="size-3.5" />}
              <Text>{t("chat.sharePage.retry")}</Text>
            </Button>
          </View>
        ) : null}
      </RecipientRow>
    );
  };
}

function PreviewButton(props: { shared: Shared; title: string; group: SharePageGroup }) {
  const { shared } = props;
  const html = signal<string | null>(null);
  const loading = signal(false);
  let frame: WebViewRef | null = null;
  const reply = (message: ViewerMessage) => frame?.postMessage(JSON.stringify(message));
  const open = async () => {
    loading.set(true);
    const { part } = shared.props;
    try {
      const fetchPreview = shared.props.fetchSharePagePreview ?? unavailable;
      html.set(await fetchPreview(part.sessionID, part.callID));
    } catch (error) {
      if (error instanceof Error && shared.turnedOff(error)) shared.state().turnOff(error);
      else toast.error(t("chat.sharePage.openFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      loading.set(false);
    }
  };
  const onMessage = (data: string) => {
    try {
      if (!shareSubmitMessageSchema.safeParse(JSON.parse(data)).success) return;
    } catch {
      return;
    }
    const refusal = t("chat.sharePage.preview.noSend");
    reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: false, error: refusal });
    toast.info(refusal);
  };
  return [
    <Button
      testID={shared.id("open")}
      size="sm"
      variant="ghost"
      class="ms-auto"
      disabled={loading()}
      accessibilityLabel={t("chat.sharePage.open")}
      onPress={() => { void open(); }}
    >
      {loading() ? <Spinner class="size-3.5" /> : <Icon name="eye" class="size-3.5" />}
      <Text>{t("chat.sharePage.open")}</Text>
    </Button>,
    <Dialog open={html() !== null} onOpenChange={(next) => { if (!next) html.set(null); }}>
      <DialogContent testID={shared.id("preview")} class="max-w-[72rem] gap-0 overflow-hidden bg-background p-0">
        <DialogTitle class="truncate px-5 py-4 pe-12">{props.title}</DialogTitle>
        {() => {
          const page = html();
          return page !== null ? (
            <WebView
              ref={(ref: WebViewRef) => { frame = ref; }}
              html={page}
              allowNavigation={[]}
              accessibilityLabel={props.title}
              class={`h-[${Math.min(768, windowSize().height * 0.75)}px] w-full`}
              onLoad={() => reply({ source: SHARE_VIEWER_SOURCE, type: "init", wantsAnswer: props.group.expectAnswer, locale: locale() })}
              onMessage={(event) => onMessage(event.data)}
            />
          ) : null;
        }}
      </DialogContent>
    </Dialog>,
  ];
}

export function SharedPageCard(props: SharedPageCardProps) {
  const state = () => props.sharePageGroup ?? IDLE_GROUP;
  const shared: Shared = {
    props,
    state,
    turnedOff: (error) => props.isSharingTurnedOff?.(error) ?? false,
    id: (part) => (props.testID ? `${props.testID}-${part}` : undefined),
  };

  return () => {
    const current = state();
    const group = current.group;
    const available = props.available !== false;
    const title = props.page.title || group?.title || t("chat.htmlRender.untitled");

    if (current.turnedOff) {
      return [
        props.plainPage,
        <Text testID={props.testID} class={cx("text-[13px] leading-[19.5px] text-muted-foreground", !props.pageBelow && "mb-2")}>
          {current.sentBeforeTurnedOff ? t("chat.sharePage.turnedOffAfterSend") : t("chat.sharePage.turnedOff")}
        </Text>,
      ];
    }

    const drafting = group?.kind === "message" && group.recipients.some((recipient) => recipient.status === "draft");
    const recipients = group ? (
      <View testID={shared.id("recipients")} role="list" class="mt-2.5 gap-2">
        {group.recipients.map((recipient) => <CardRecipientRow shared={shared} group={group} recipient={recipient} />)}
      </View>
    ) : null;

    return (
      <View testID={props.testID} class={cx("mt-2 rounded-xl bg-oc-tile px-3 py-2.5", !props.pageBelow && "mb-2")}>
        <View class="min-w-0 flex-row items-center gap-2">
          <Icon name="send-plane" class="size-4 shrink-0 text-muted-foreground" />
          <Text testID={shared.id("title")} class="min-w-0 shrink truncate text-[13.5px] leading-[20px] text-foreground">{title}</Text>
          {group?.documentState === "ready" ? <PreviewButton shared={shared} title={title} group={group} /> : null}
        </View>
        {group?.kind === "message"
          ? (drafting ? null : (
            <Text testID={shared.id("message-text")} class="mt-1.5 line-clamp-6 whitespace-pre-wrap text-start text-[13px] leading-[19.5px] text-foreground">
              {group.message ?? ""}
            </Text>
          ))
          : group?.kind === "plan" && group.plan
            ? <PlanPreview testID={shared.id("plan")} steps={group.plan} />
            : <SharedPageSummary testID={shared.id("summary")} page={props.page} summary={group?.summary ?? props.page.share.summary ?? null} />}

        {!available ? (
          <Text class="mt-2 text-[13px] leading-[19.5px] text-muted-foreground">{t("chat.sharePage.unavailable")}</Text>
        ) : group && drafting ? (
          <MessageDraft shared={shared} group={group}>{recipients}</MessageDraft>
        ) : group ? [
          group.documentState === "preparing" ? <DocumentUpload shared={shared} /> : null,
          recipients,
        ] : (
          <View testID={shared.id("status")} class="mt-2 flex-row items-center gap-2 text-[13px] leading-[19.5px] text-muted-foreground">
            {current.missing ? <Text>{t("chat.sharePage.missing")}</Text>
              : current.error ? [
                <Text>{t("chat.sharePage.loadFailed")}</Text>,
                <Button testID={shared.id("reload")} size="xs" variant="ghost" label={t("chat.sharePage.retry")} onPress={() => { void current.reload(); }} />,
              ] : (
                <View class="flex-row items-center">
                  <Text>{t("chat.sharePage.loading")}</Text>
                  <BusyDots />
                </View>
              )}
          </View>
        )}
      </View>
    );
  };
}
