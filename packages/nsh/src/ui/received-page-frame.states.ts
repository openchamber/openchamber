import type { JsonValue } from "@/lib/opencode/model";
import type { ReceivedPage } from "@/lib/received-pages/api";
import { SHARE_DOCUMENT_SOURCE } from "@/share-document/protocol";

import type { ReceivedPageFrameProps } from "./received-page-frame";

type Submit = { source: typeof SHARE_DOCUMENT_SOURCE; type: "submit"; data: JsonValue; summary: string; verified: boolean };

export const pageSubmit = (data: JsonValue, summary: string, verified = true): Submit =>
  ({ source: SHARE_DOCUMENT_SOURCE, type: "submit", data, summary, verified });

export const pick = pageSubmit({ pick: "b" }, "Pick B");
export const formAnswer = pageSubmit({ button: "Send", values: { color: "Blue" } }, "Which color? Blue");
export const messageReply = "Sushi, and book for six";
export const messageAnswer = pageSubmit({ reply: messageReply, note: "x" }, "Pizza");
const form = 'root = Stack([c])\nc = Card("Pick", [q])\nq = Choice("color", ["Blue", "Green"], "Which color?")';
const plan = { format: "plan", text: "", summary: null, steps: [{ id: "one", title: "Check the migration", detail: null }] } as const;

export type ReceivedPageFrameState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Pick<ReceivedPageFrameProps, "receivedId" | "html" | "title" | "takesAnswer" | "answer" | "reviewBeforeSending" | "source">;
  draft?: Submit;
  driver?: boolean;
};

export const frameId = (name: string) => `received-page-frame-${name}`;
const state = (
  name: string,
  options: Partial<Omit<ReceivedPageFrameState, "id" | "props">> & Partial<ReceivedPageFrameState["props"]> = {},
): ReceivedPageFrameState => {
  const { width = 290, height = 238, direction = "ltr", draft, driver, ...props } = options;
  return {
    id: frameId(name), width, height, direction, draft, driver,
    props: { receivedId: name, html: "<!doctype html><html><head></head><body></body></html>", title: "Migration plan", takesAnswer: true, answer: null, reviewBeforeSending: !!draft, ...props },
  };
};

export const receivedPageFrameStates = [
  state("open", { driver: true }),
  state("answered", { takesAnswer: false, answer: { reply: "Looks good" } }),
  state("narrow", { width: 216, draft: pick }),
  state("form", { height: 490, source: { format: "ui", text: form, summary: null }, draft: formAnswer }),
  state("message", { source: { format: "message", text: "Lunch?", summary: null }, draft: messageAnswer }),
  state("rtl", {
    direction: "rtl", title: "خطة ترحيل الشريط الجانبي",
    draft: pageSubmit(null, "راجعت خطة ترحيل الشريط الجانبي. أقترح أن ننقل الإعدادات أولاً ونختبرها قبل نقل بقية القوائم إلى النافذة الجديدة."),
  }),
  state("plan-empty", { source: { ...plan, steps: [...plan.steps] }, draft: pageSubmit({ comments: [] }, "Ignored") }),
  state("plan-comment", { source: { ...plan, steps: [...plan.steps] }, draft: pageSubmit({ comments: [{ stepId: "one", text: "Check the defaults first." }] }, "Ignored") }),
  state("invalid", { draft: pageSubmit(null, "") }),
  state("long-summary", { draft: pageSubmit(null, "review ".repeat(76)) }),
  state("large-data", { draft: pageSubmit({ payload: "x".repeat(16_000) }, "Pick B") }),
];

export function answeredPage(state: ReceivedPageFrameState, answer: { data: JsonValue; summary: string }): ReceivedPage {
  return {
    receivedId: state.props.receivedId, status: "answered", wantsAnswer: true, opened: true,
    host: "example.test", shareId: null, kind: null, expiresAt: null, attemptsLeft: null,
    title: state.props.title, source: state.props.source ?? null, answer: { data: answer.data, summary: answer.summary, submittedAt: 1 },
    via: state.draft ? "account" : "link", sender: null,
  };
}
