import { cleanup, effect, signal, View } from "nsh";

import { pageAnswerSummary, uiBlockAnswerData, type UiBlockAnswer } from "@/components/chat/uiBlocks/answer";
import type { JsonValue } from "@/lib/opencode/model";
import type { SharePageData } from "@/share-document/page";

import { getLocaleDirection, showLocale } from "../lib/i18n";
import type { Locale } from "../lib/i18n";
import { MessageSharePage, PlanSharePage } from "./authored-share-page";
import type { AuthoredAnswers, ShareSend } from "./authored-share-page";
import { UiBlock } from "./ui-block";
import type { UiBlockHost } from "./ui-block";

export type SharePageProps = {
  page: SharePageData;
  initialLocale: Locale;
  subscribeLocale: (listener: (locale: Locale) => void) => (() => void) | void;
  subscribeAnswer: (listener: (answer: JsonValue) => void) => (() => void) | void;
  submit: (data: JsonValue, summary: string) => Promise<void>;
  answers?: AuthoredAnswers;
  testID?: string;
};

export function SharePage(props: SharePageProps) {
  const locale = signal(props.initialLocale);
  const sent = signal<JsonValue | null>(null);
  let sending = false;
  let mounted = true;
  cleanup(() => { mounted = false; });
  effect(() => {
    const detach = props.subscribeLocale(locale.set);
    if (detach) cleanup(detach);
  });
  effect(() => {
    const detach = props.subscribeAnswer(sent.set);
    if (detach) cleanup(detach);
  });
  effect(() => { void showLocale(locale()); });

  const send = async (data: JsonValue, summary: string) => {
    if (sending || sent() !== null || !props.page.expectAnswer) return;
    sending = true;
    try {
      await props.submit(data, summary);
      if (mounted && sent() === null) sent.set(data);
    } finally {
      sending = false;
    }
  };

  return () => {
    const page = props.page;
    const submitted = sent();
    const pageSend: ShareSend = submitted !== null || !page.expectAnswer ? null : send;
    const host: UiBlockHost = {
      kind: "page",
      submit: pageSend ? (answer: UiBlockAnswer) => pageSend(answer.data, pageAnswerSummary(answer.summary)) : null,
      answered: uiBlockAnswerData.safeParse(submitted).data ?? null,
    };
    return (
      <View class="w-full" style={{ direction: getLocaleDirection(locale()) }}>
        {"ui" in page ? <UiBlock testID={props.testID} source={page.ui} complete host={host} /> : page.format === "message" ? (
          <MessageSharePage testID={props.testID} title={page.title} text={page.text} sent={submitted} send={pageSend} answers={props.answers} />
        ) : (
          <PlanSharePage testID={props.testID} title={page.title} steps={page.steps} sent={submitted} send={pageSend} answers={props.answers} />
        )}
      </View>
    );
  };
}
