import type { JsonValue, ToolPart } from "@/lib/opencode/model";

export const FRAME_UNIT = "html-render-frame";
export const TITLE = "Release preview";
export const PAGE_TEXT = "A release preview for the next build.";
export const ANSWER_TEXT = "Use layout B";

const BODY = `<style>body{margin:0;padding:8px}p{margin:0;line-height:20px}</style><p>${PAGE_TEXT}</p>`;
const BUTTON = `<button class="oc-button" type="button" onclick="openchamber.submit({layout:'b'},'${ANSWER_TEXT}')">${ANSWER_TEXT}</button>`;

export type FrameState = {
  id: string;
  mode?: "show" | "waiting" | "answered" | "declined" | "not-drawn" | "unanswered" | "later" | "ui" | "shared" | "refused";
  offline?: boolean;
  mobile?: boolean;
  vscode?: boolean;
  scriptError?: boolean;
  rejectAnswer?: boolean;
  hasButton?: boolean;
  pendingImages?: boolean;
  width?: number;
  locale?: "ar" | "uk";
};

export const frameStates: readonly FrameState[] = [
  { id: FRAME_UNIT },
  { id: `${FRAME_UNIT}-waiting`, mode: "waiting" },
  { id: `${FRAME_UNIT}-inline-decline`, mode: "waiting", hasButton: true },
  { id: `${FRAME_UNIT}-answered`, mode: "answered", hasButton: true },
  { id: `${FRAME_UNIT}-declined`, mode: "declined" },
  { id: `${FRAME_UNIT}-unanswered`, mode: "unanswered" },
  { id: `${FRAME_UNIT}-not-drawn`, mode: "not-drawn", scriptError: true },
  { id: `${FRAME_UNIT}-script-error`, mode: "waiting", scriptError: true },
  { id: `${FRAME_UNIT}-report-failure`, mode: "waiting", scriptError: true, rejectAnswer: true },
  { id: `${FRAME_UNIT}-loading`, mode: "waiting", pendingImages: true },
  { id: `${FRAME_UNIT}-later`, mode: "later" },
  { id: `${FRAME_UNIT}-rejected`, mode: "waiting", rejectAnswer: true },
  { id: `${FRAME_UNIT}-offline`, mode: "waiting", offline: true },
  { id: `${FRAME_UNIT}-shared`, mode: "shared" },
  { id: `${FRAME_UNIT}-mobile`, mobile: true, width: 360 },
  { id: `${FRAME_UNIT}-vscode`, vscode: true },
  { id: `${FRAME_UNIT}-narrow`, width: 280 },
  { id: `${FRAME_UNIT}-rtl`, locale: "ar", mode: "waiting" },
  { id: `${FRAME_UNIT}-uk`, locale: "uk", mode: "waiting" },
  { id: `${FRAME_UNIT}-ui`, mode: "ui" },
  { id: `${FRAME_UNIT}-refused`, mode: "refused" },
];

export function frameState(id: string | null | undefined): FrameState {
  return frameStates.find((state) => state.id === id) ?? frameStates[0];
}

export function makePart(state: FrameState): ToolPart {
  const mode = state.mode ?? "show";
  const input: ToolPart["state"]["input"] = {
    title: TITLE,
    html: `${state.scriptError ? `<script>throw new Error('Fixture script failed')</script>` : BODY}${state.hasButton ? BUTTON : ""}${state.pendingImages ? '<img src="/workspace/page-image.png">' : ""}`,
    awaitAnswer: mode === "waiting" || mode === "unanswered",
    answerLater: mode === "later",
  };
  if (mode === "ui") input.ui = 'root = Stack([body])\nbody = Text("A release preview for the next build.")';
  if (mode === "shared") input.share = { recipients: ["Reader"], summary: TITLE, expectAnswer: false };
  const answer: JsonValue = mode === "answered" ? { answered: true, summary: ANSWER_TEXT, data: { layout: "b" } }
    : mode === "declined" ? { answered: false, reason: "declined" }
      : mode === "not-drawn" ? { answered: false, reason: "ui-not-drawn" } : null;
  const part = { type: "tool", tool: "openchamber_render", id: `part-${state.id}`, sessionID: "ses_html_fixture", messageID: "msg_html_fixture", callID: `call-${state.id}` } as const;
  if (mode === "waiting") return { ...part, state: { status: "running", input, time: { start: 1 } } };
  if (mode === "unanswered") return { ...part, state: { status: "error", input, error: "Stopped", time: { start: 1, end: 2 } } };
  return { ...part, state: { status: "completed", input, output: "{}", metadata: { openchamber: { ok: mode !== "refused", answer } }, time: { start: 1, end: 2 } } };
}
