import { computed, effect, Scroll, signal, Text, untracked, View, WebView } from "nsh";
import type { JSX, WebViewRef } from "nsh";
import { z } from "zod";
import { reviewAnswer } from "@/components/chat/sharePages/received/answerReview";
import type { AnswerReview, PageQuestions } from "@/components/chat/sharePages/received/answerReview";
import { sharePageForm } from "@/components/chat/sharePages/questions";
import type { JsonValue } from "@/lib/opencode/model";
import type { ReceivedPage } from "@/lib/received-pages/api";
import { SHARE_DOCUMENT_SOURCE, SHARE_VIEWER_SOURCE } from "@/share-document/protocol";
import type { ViewerMessage } from "@/share-document/protocol";

import { locale, t } from "../lib/i18n";
import { AnswerReviewView } from "./answer-review-view";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { FOCUS_FILL } from "./focus";
import { Spinner } from "./spinner";

const submitSchema = z.object({
  source: z.literal(SHARE_DOCUMENT_SOURCE),
  type: z.literal("submit"),
  data: z.json().catch(null),
  summary: z.string(),
  verified: z.boolean().catch(false),
  token: z.string(),
});

type AnswerDraft = { data: JsonValue; summary: string; form: PageQuestions | null };

export type ReceivedPageShell = {
  html: string;
  token: string;
  page: string;
  locked: string;
  hostSource: string;
};

type PostMessage = (message: string) => void;

export type ReceivedPageSurfaceProps = {
  testID?: string;
  title: string;
  html?: string;
  onLoad: (post: PostMessage) => void;
  onMessage: (data: string) => void;
};

function NativePageSurface(props: ReceivedPageSurfaceProps) {
  let frame: WebViewRef | undefined;
  return (
    <WebView
      ref={(node: WebViewRef) => { frame = node; }}
      testID={props.testID}
      accessibilityLabel={props.title}
      html={props.html ?? ""}
      javaScriptEnabled={props.html !== undefined}
      allowNavigation={[]}
      incognito
      onLoad={() => props.onLoad((data) => frame?.postMessage(data))}
      onMessage={(event) => props.onMessage(event.data)}
      class="min-h-0 w-full flex-1"
    />
  );
}

export type ReceivedPageFrameProps = {
  receivedId: string;
  html: string;
  title: string;
  takesAnswer: boolean;
  answer: JsonValue | null;
  reviewBeforeSending?: boolean;
  source?: ReceivedPage["source"];
  onAnswered: (page: ReceivedPage) => void;
  shell?: ReceivedPageShell;
  surface?: (props: ReceivedPageSurfaceProps) => JSX.Element;
  answerReceivedPage?: (receivedId: string, answer: { data: JsonValue; summary: string }) => Promise<ReceivedPage>;
  testID?: string;
};

const parseSubmit = (raw: string) => {
  try {
    return submitSchema.safeParse(JSON.parse(raw));
  } catch {
    return null;
  }
};

export function ReceivedPageFrame(props: ReceivedPageFrameProps) {
  let post: PostMessage | undefined;
  let loadedHtml: string | undefined;
  let sending = false;
  const draft = signal<AnswerDraft | null>(null);
  const posting = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const { confirm, dialog } = useConfirmDialog({ cancel: t("chat.sharedPage.confirm.cancel") }, part("confirm"));
  const sendFailed = () => t("chat.sharedPage.panel.sendFailed");

  const reply = (message: ViewerMessage) => post?.(JSON.stringify(message));
  const wantsAnswer = computed(() => props.takesAnswer);
  const savedAnswer = computed(() => props.answer);
  const init = (): ViewerMessage => {
    const answer = savedAnswer();
    return { source: SHARE_VIEWER_SOURCE, type: "init", wantsAnswer: wantsAnswer(), locale: locale(), ...(answer !== null && { answer }) };
  };
  const onLoad = (next: PostMessage) => {
    const shell = props.shell;
    if (!shell) return;
    post = next;
    loadedHtml = shell.html;
    next(JSON.stringify({ source: shell.hostSource, type: "page", page: shell.page, locked: shell.locked }));
    reply(init());
  };
  effect(() => {
    const message = init();
    if (untracked(() => props.shell?.html === loadedHtml)) reply(message);
  });

  const answerTo = (receivedId: string, data: JsonValue, summary: string) => {
    if (!props.answerReceivedPage) return Promise.reject(new Error(sendFailed()));
    return props.answerReceivedPage(receivedId, { data, summary });
  };

  const handle = async (raw: string) => {
    if (!props.shell) return;
    const parsed = parseSubmit(raw);
    if (!parsed?.success || parsed.data.token !== props.shell.token) return;
    if (!props.takesAnswer || sending) {
      reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: false, error: sendFailed() });
      return;
    }
    sending = true;
    const receivedId = props.receivedId;
    if (props.reviewBeforeSending) {
      const program = props.source?.format === "ui" ? props.source.text : null;
      draft.set({ data: parsed.data.data, summary: parsed.data.summary, form: program === null ? null : sharePageForm(program) });
      return;
    }
    if (
      !parsed.data.verified &&
      !(await confirm({
        title: t("chat.sharedPage.confirm.title"),
        message: parsed.data.summary,
        action: t("chat.sharedPage.confirm.send"),
        decline: t("chat.sharedPage.confirm.cancel"),
      }))
    ) {
      sending = false;
      reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: false, error: sendFailed() });
      return;
    }
    answerTo(receivedId, parsed.data.data, parsed.data.summary)
      .then(
        (page) => {
          reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: true, error: null });
          props.onAnswered(page);
        },
        (error) => {
          reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: false, error: error instanceof Error ? error.message : sendFailed() });
        },
      )
      .finally(() => {
        sending = false;
      });
  };

  const edit = () => {
    draft.set(null);
    sending = false;
    reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: false, error: t("chat.sharedPage.draft.editing") });
  };

  const planText = () => ({
    none: t("shareDocument.plan.looksGood"),
    one: (step: number, excerpt: string) => t("shareDocument.plan.summaryOne", { step, excerpt }),
    many: (count: number, steps: string, excerpt: string) => t("shareDocument.plan.summaryMany", { count, steps, excerpt }),
  });

  const review = computed((): AnswerReview | null => {
    const current = draft();
    return current ? reviewAnswer(props.source ?? null, current.data, current.summary, planText(), current.form) : null;
  });

  const sendReviewed = (reviewed: AnswerReview) => {
    posting.set(true);
    answerTo(props.receivedId, reviewed.data, reviewed.summary)
      .then(
        (page) => {
          reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: true, error: null });
          props.onAnswered(page);
        },
        (error) => {
          reply({ source: SHARE_VIEWER_SOURCE, type: "submit-result", ok: false, error: error instanceof Error ? error.message : sendFailed() });
        },
      )
      .finally(() => {
        draft.set(null);
        posting.set(false);
        sending = false;
      });
  };

  const draftPanel = () => {
    const current = review();
    if (!current) return null;
    return (
      <View testID={part("draft")} class="max-h-[55%] shrink-0 gap-2 bg-status-info-background px-3 py-2.5 text-[13px] leading-[19.5px]">
        <Text testID={part("draft-label")} class="text-[13.5px] leading-[20px] text-foreground">{t("chat.sharedPage.draft.label")}</Text>
        <Scroll class="min-h-0 shrink">
          <AnswerReviewView review={current} />
        </Scroll>
        <View class="shrink-0 flex-row flex-wrap gap-1.5">
          <Button
            testID={part("send")}
            size="sm"
            class={`${FOCUS_FILL}${posting() ? " px-2" : ""}`}
            accessibilityLabel={t("chat.sharedPage.draft.send")}
            disabled={posting() || current.problem !== null}
            onPress={() => {
              if (current.problem === null && !posting()) sendReviewed(current);
            }}
          >
            {posting() ? <Spinner testID={part("posting")} class="size-3.5" /> : null}
            <Text>{t("chat.sharedPage.draft.send")}</Text>
          </Button>
          <Button testID={part("edit")} size="sm" variant="ghost" class={FOCUS_FILL} label={t("chat.sharedPage.draft.edit")} disabled={posting()} onPress={edit} />
        </View>
      </View>
    );
  };

  const Surface = props.surface ?? NativePageSurface;
  return (
    <View testID={props.testID} class="size-full min-h-0 flex-col">
      <Surface
        testID={part("page")}
        title={props.title}
        html={props.shell?.html}
        onLoad={onLoad}
        onMessage={(data) => { void handle(data); }}
      />
      {draftPanel()}
      {dialog}
    </View>
  );
}
