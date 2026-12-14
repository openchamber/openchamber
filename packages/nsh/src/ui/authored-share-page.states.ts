import type { JsonValue } from "@/lib/opencode/model";
import type { SharePlanStep } from "@/share-document/page";

export type AuthoredSharePageState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  page: "message" | "plan";
  title: string;
  text?: string;
  steps?: SharePlanStep[];
  sent: JsonValue | null;
  canSend: boolean;
  sendResult?: "fail" | "pending";
};

export const SHARE_SEND_FAILURE = "This link has expired. Ask for a new one.";

const MESSAGE = "Lunch on Friday: **sushi at noon** or the usual place at one?\n\n- Sushi needs a booking by Thursday\n- The usual place takes walk-ins";

const STEPS: SharePlanStep[] = [
  { id: "s1", title: "Move the search index to disk", detail: "The index is rebuilt on start today, which takes **40 s** on a large project." },
  { id: "s2", title: "Drop the in-memory cache once the index reads fast enough", detail: null },
  { id: "db", title: "Migrate", detail: "Runs once, on the first start after the update." },
];

export const authoredSharePageStates: readonly AuthoredSharePageState[] = [
  { id: "share-message", width: 520, direction: "ltr", page: "message", title: "Lunch plan", text: MESSAGE, sent: null, canSend: true },
  { id: "share-message-sent", width: 520, direction: "ltr", page: "message", title: "Lunch plan", text: MESSAGE, sent: { reply: "Sushi, at noon.\nI will book it." }, canSend: true },
  { id: "share-message-readonly", width: 520, direction: "ltr", page: "message", title: "", text: MESSAGE, sent: null, canSend: false },
  { id: "share-plan", width: 520, direction: "ltr", page: "plan", title: "Index on disk", steps: STEPS, sent: null, canSend: true },
  { id: "share-plan-commented", width: 520, direction: "ltr", page: "plan", title: "Index on disk", steps: STEPS, sent: { comments: [{ stepId: "db", text: "Not before Friday." }] }, canSend: true },
  { id: "share-plan-approved", width: 520, direction: "ltr", page: "plan", title: "Index on disk", steps: STEPS, sent: { comments: [] }, canSend: true },
  { id: "share-plan-readonly", width: 520, direction: "ltr", page: "plan", title: "Index on disk", steps: STEPS, sent: null, canSend: false },
  { id: "share-message-failing", width: 520, direction: "ltr", page: "message", title: "Lunch plan", text: MESSAGE, sent: null, canSend: true, sendResult: "fail" },
  { id: "share-plan-pending", width: 520, direction: "ltr", page: "plan", title: "Index on disk", steps: STEPS, sent: null, canSend: true, sendResult: "pending" },
  { id: "share-plan-narrow", width: 220, direction: "ltr", page: "plan", title: "Перенести пошуковий індекс на диск", steps: STEPS, sent: null, canSend: true },
  { id: "share-message-rtl", width: 520, direction: "rtl", page: "message", title: "خطة الغداء", text: "الغداء يوم الجمعة: سوشي عند الظهر؟", sent: null, canSend: true },
];
