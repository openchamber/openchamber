import { View, computed, effect, signal, untracked } from "nsh";

import { parseUiBlock } from "@/components/chat/uiBlocks/catalog";
import { pageAnswerSummary, uiBlockAnswerData, type UiBlockAnswer } from "@/components/chat/uiBlocks/answer";
import type { UiBlockHost } from "@/components/chat/uiBlocks/UiBlock";
import type { PageDecline } from "@/components/chat/message/parts/usePageDecline";
import { useGuestsStore } from "@/lib/guests/store";
import type { ToolPart } from "@/lib/opencode/model";
import type { RenderedPageAsk } from "@/lib/opencode/tools";
import type { answerRenderedPage as AnswerRenderedPage } from "@/lib/renderPageAnswer";

import { t } from "../lib/i18n";
import { DeclinePageButton } from "./decline-page-button";
import { PageAskStatus } from "./page-ask-status";
import { replyExtensionBlocks, replyExtensionPane } from "./reply-extension-blocks";
import { toast } from "./toast";
import { UiBlock } from "./ui-block";

export type RenderedPageAnswer = Parameters<typeof AnswerRenderedPage>[0];

export type UiPageFrameProps = {
  part: ToolPart;
  source: string;
  ask: RenderedPageAsk;
  directory?: string;
  answerRenderedPage?: (answer: RenderedPageAnswer) => Promise<void>;
  dispatchPageWaiting?: (pageId: string) => void;
  chatActionUnavailable?: () => boolean;
  pageBelow?: "page" | "block" | undefined;
  testID?: string;
};

const deliverNowhere = async (): Promise<void> => {};

export function UiPageFrame(props: UiPageFrameProps) {
  const sentSummary = signal<string | null>(null);
  const decline = signal<PageDecline>("idle");
  const send = (answer: RenderedPageAnswer) => (props.answerRenderedPage ?? deliverNowhere)(answer);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const waiting = computed(() => props.ask.kind === "waiting" && sentSummary() === null && decline() !== "declined");
  const blocking = computed(() => {
    const ask = props.ask;
    return waiting() && ask.kind === "waiting" && ask.later !== true;
  });
  const catalogReady = computed(() => useGuestsStore((state) => state.status === "ready"));
  const mayReportNotDrawn = computed(() => waiting() && (blocking() || catalogReady()));

  const submit = async (answer: UiBlockAnswer) => {
    const { sessionID, callID } = props.part;
    const summary = pageAnswerSummary(answer.summary);
    try {
      await send({ sessionId: sessionID, callId: callID, summary, data: answer.data });
      sentSummary.set(summary);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toast.error(t("chat.htmlRender.answerFailed"), { description: message });
      throw error;
    }
  };

  const sendDecline = async () => {
    if (props.chatActionUnavailable?.()) return;
    const { sessionID, callID } = props.part;
    decline.set("sending");
    try {
      await send({ sessionId: sessionID, callId: callID, declined: true });
      decline.set("declined");
    } catch (error) {
      decline.set("idle");
      const message = error instanceof Error ? error.message : String(error);
      toast.error(t("chat.htmlRender.answerFailed"), { description: message });
    }
  };

  const host = computed<UiBlockHost>(() => {
    const ask = props.ask;
    const answered = ask.kind === "answered" ? uiBlockAnswerData.safeParse(ask.data) : null;
    return {
      kind: "page",
      submit: waiting() && decline() === "idle" ? submit : null,
      answered: answered?.success ? answered.data : null,
    };
  });

  let reported = false;
  const reportNotDrawn = computed(() => {
    const may = mayReportNotDrawn();
    const { sessionID, callID } = props.part;
    return (errors: string[]) => {
      if (!may || reported) return;
      reported = true;
      void send({ sessionId: sessionID, callId: callID, notDrawn: errors }).catch(() => {});
    };
  });

  effect(() => {
    if (blocking()) untracked(() => props.dispatchPageWaiting?.(props.part.id));
  });

  const shownAsk = computed<RenderedPageAsk>(() => (decline() === "declined" && props.ask.kind === "waiting" ? { kind: "declined" } : props.ask));
  const answeredSummary = computed(() => {
    const ask = props.ask;
    return ask.kind === "answered" ? ask.summary : sentSummary() ?? undefined;
  });

  const extensions = replyExtensionBlocks(() => props.directory ?? "");
  const renderBlockPane = replyExtensionPane({
    get directory() { return props.directory || undefined; },
    get sessionId() { return props.part.sessionID; },
  });
  const drawn = computed(() => parseUiBlock(props.source, true, false, extensions().blocks).kind === "ready");
  const saysStatus = computed(() => answeredSummary() !== undefined || !["show", "later"].includes(shownAsk().kind));

  const marginBelow = () => {
    const wide = drawn() && !saysStatus();
    if (props.pageBelow) return wide && props.pageBelow === "page" ? "mb-1" : "";
    return wide ? "mb-3" : "mb-2";
  };

  return (
    <View testID={props.testID} class={`${drawn() ? "mt-3" : "mt-2"} ${marginBelow()}`}>
      <UiBlock
        testID={id("block")}
        source={props.source}
        complete
        marginClass=""
        textClass="text-[16px] leading-[26px]"
        host={host()}
        onNotDrawn={reportNotDrawn()}
        extensionBlocks={extensions().blocks}
        unreadExtensions={extensions().unread}
        renderBlockPane={renderBlockPane}
        actions={waiting() ? (
          <DeclinePageButton testID={id("decline")} onDecline={() => void sendDecline()} disabled={decline() === "sending"} />
        ) : null}
      />
      <PageAskStatus testID={id("status")} ask={shownAsk()} answeredSummary={answeredSummary()} class={drawn() ? "mt-3" : "mt-1"} />
    </View>
  );
}
