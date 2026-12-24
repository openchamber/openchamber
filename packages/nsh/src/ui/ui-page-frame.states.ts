import type { ToolPart } from "@/lib/opencode/model";
import type { RenderedPageAsk } from "@/lib/opencode/tools";

export type UiPageFrameState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    source: string;
    ask: RenderedPageAsk;
  };
};

const QUESTION = 'root = Stack([q])\nq = Text("Which color should the header use?")';
const LONG_QUESTION = 'root = Stack([q])\nq = Text("Which color should the header use on the settings screen, the session list and every dialog that opens above them?")';
const RTL_QUESTION = 'root = Stack([q])\nq = Text("ما اللون الذي يجب أن يستخدمه الرأس؟")';
const LONG_SUMMARY = "Red, with a darker border on hover and a lighter fill for the selected row in the session list";

export const uiPageFrameStates: readonly UiPageFrameState[] = [
  { id: "ui-page-frame-waiting", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "waiting" } } },
  { id: "ui-page-frame-waiting-later", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "waiting", later: true } } },
  { id: "ui-page-frame-show", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "show" } } },
  { id: "ui-page-frame-answered", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "answered", summary: "Red", data: null } } },
  { id: "ui-page-frame-answered-lines", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "answered", summary: "Red\n  with a darker border", data: null } } },
  { id: "ui-page-frame-answered-undelivered", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "answered", summary: "Red", data: null, undelivered: true } } },
  { id: "ui-page-frame-answered-in-chat", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "answered-in-chat" } } },
  { id: "ui-page-frame-chat-sent-earlier", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "chat-sent-earlier" } } },
  { id: "ui-page-frame-not-drawn", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "not-drawn" } } },
  { id: "ui-page-frame-declined", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "declined" } } },
  { id: "ui-page-frame-declined-undelivered", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "declined", undelivered: true } } },
  { id: "ui-page-frame-unanswered", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "unanswered" } } },
  { id: "ui-page-frame-later", width: 360, direction: "ltr", props: { source: QUESTION, ask: { kind: "later" } } },
  { id: "ui-page-frame-not-drawable", width: 480, direction: "ltr", props: { source: "root = Bogus()", ask: { kind: "waiting" } } },
  { id: "ui-page-frame-not-drawable-later", width: 480, direction: "ltr", props: { source: "root = Bogus()", ask: { kind: "waiting", later: true } } },
  { id: "ui-page-frame-long", width: 360, direction: "ltr", props: { source: LONG_QUESTION, ask: { kind: "answered", summary: LONG_SUMMARY, data: null, undelivered: true } } },
  { id: "ui-page-frame-narrow", width: 160, direction: "ltr", props: { source: QUESTION, ask: { kind: "waiting" } } },
  { id: "ui-page-frame-rtl", width: 360, direction: "rtl", props: { source: RTL_QUESTION, ask: { kind: "answered", summary: "أحمر مع حدود أغمق", data: null } } },
];

export function uiPageFramePart(id: string): ToolPart {
  return {
    id: `part-${id}`,
    sessionID: "ses-fixture",
    messageID: "msg-fixture",
    type: "tool",
    tool: "openchamber_render",
    callID: `call-${id}`,
    state: { status: "pending", input: {}, raw: "" },
  };
}
