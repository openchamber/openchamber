import type { AnswerReview } from "@/components/chat/sharePages/received/answerReview";

type Frame = {
  id: `answer-review-view-${string}`;
  review: AnswerReview;
  open?: boolean;
  width?: number;
  direction?: "rtl";
};

const formData = { button: "Send", values: { color: "Blue" } };
const formSummary = "Which color? Blue";
const form: AnswerReview = {
  kind: "form",
  rows: [{ label: "Which color?", value: "Blue", note: null }],
  note: null,
  data: formData,
  summary: formSummary,
  problem: null,
  fields: [
    { key: "button", value: formData.button, type: "string" },
    { key: "values", value: JSON.stringify(formData.values, null, 2), type: "json" },
  ],
};

const reply = "Rendez-vous à la gare.\nApportez le dossier  bleu.\n\nJe réserverai une table.";
const message: AnswerReview = {
  kind: "message",
  reply,
  data: { reply },
  summary: "Rendez-vous à la gare.",
  problem: null,
  fields: [{ key: "reply", value: reply, type: "string" }],
};

const comments = [
  { number: 2, title: "Migrate", text: "Not before Friday" },
  { number: 4, title: "Review the results", text: "Compare with the baseline.\nKeep both reports." },
];
const planData = { comments: [{ stepId: "db", text: comments[0].text }, { stepId: "report", text: comments[1].text }] };
const plan: AnswerReview = {
  kind: "plan",
  comments,
  data: planData,
  summary: "2. Not before Friday",
  problem: null,
  fields: [{ key: "comments", value: JSON.stringify(planData.comments, null, 2), type: "json" }],
};

const actionData = {
  button: "Approve",
  value: "approved",
  values: { comment: "Ready to ship", unlabeled: "No further changes" },
  notes: { color: "darker is fine" },
  note: "thanks",
};

const payload = { flag: "true", on: true, count: 2, empty: null, values: { pick: ["a", "b"] } };
const raw: AnswerReview = {
  kind: "data",
  data: payload,
  summary: "Approve",
  problem: null,
  fields: [
    { key: "flag", value: payload.flag, type: "string" },
    { key: "on", value: "true", type: "scalar" },
    { key: "count", value: "2", type: "scalar" },
    { key: "empty", value: "null", type: "scalar" },
    { key: "values", value: JSON.stringify(payload.values, null, 2), type: "json" },
  ],
};

const largeData = { text: "large answer ".repeat(1_300) };
const tallData = {
  files: [
    `${"archive/".repeat(12)}report-1.txt`,
    ...Array.from({ length: 10 }, (_, i) => `report-${i + 2}.txt`),
  ],
};
const unknownPlan = { comments: [{ stepId: "ghost", text: "Approve" }] };

export const answerReviewViewLocale = "fr";
export const answerReviewViewColumns: readonly { width: number; frames: readonly Frame[] }[] = [
  {
    width: 400,
    frames: [
      { id: "answer-review-view-form", review: form },
      { id: "answer-review-view-message", review: message },
      { id: "answer-review-view-narrow", review: message, width: 190 },
      { id: "answer-review-view-plan", review: plan },
      {
        id: "answer-review-view-rtl",
        direction: "rtl",
        review: {
          ...plan,
          comments: [{ number: 2, title: "ترحيل قاعدة البيانات", text: "بعد الاختبار.\nKeep the backup." }],
        },
      },
      {
        id: "answer-review-view-plan-approved",
        review: {
          ...plan,
          comments: [],
          data: { comments: [] },
          summary: "Le plan me convient",
          fields: [{ key: "comments", value: "[]", type: "json" }],
        },
      },
    ],
  },
  {
    width: 430,
    frames: [
      { id: "answer-review-view-data-open", review: raw, open: true },
      {
        id: "answer-review-view-empty-summary",
        review: { kind: "data", data: {}, summary: "", problem: "empty-summary", fields: [] },
        open: true,
      },
      {
        id: "answer-review-view-summary-too-long",
        review: { ...form, rows: [], summary: `${"Voici le résumé détaillé de la réponse reçue par la page.\n".repeat(9)}Dernière ligne.`, problem: "summary-too-long" },
      },
    ],
  },
  {
    width: 370,
    frames: [
      {
        id: "answer-review-view-data-too-large",
        review: { kind: "data", data: largeData, summary: "Payload review", problem: "data-too-large", fields: [{ key: "text", value: largeData.text, type: "string" }] },
      },
      {
        id: "answer-review-view-data-unknown-plan",
        review: { kind: "data", data: unknownPlan, summary: "Approve", problem: null, fields: [{ key: "comments", value: JSON.stringify(unknownPlan.comments, null, 2), type: "json" }] },
      },
      {
        id: "answer-review-view-data-unkeyed-scroll",
        review: { kind: "data", data: tallData.files, summary: "List of reports", problem: null, fields: [{ key: "", value: JSON.stringify(tallData.files, null, 2), type: "json" }] },
        open: true,
      },
      {
        id: "answer-review-view-form-summary",
        review: { kind: "form", rows: [], note: null, data: {}, summary: "Aucune réponse aux champs.", problem: null, fields: [] },
      },
      {
        id: "answer-review-view-form-note-only",
        review: {
          ...form,
          rows: [],
          note: "Une remarque sans réponse.",
          data: { note: "Une remarque sans réponse." },
          summary: "Une remarque sans réponse.",
          fields: [{ key: "note", value: "Une remarque sans réponse.", type: "string" }],
        },
      },
      {
        id: "answer-review-view-form-action",
        review: {
          kind: "form",
          rows: [
            { label: null, value: "Approve · approved", note: null },
            { label: "Comment", value: "Ready to ship", note: null },
            { label: "", value: "No further changes", note: null },
            { label: "Which color?", value: "", note: "darker is fine" },
          ],
          note: actionData.note,
          data: actionData,
          summary: "Comment: Ready to ship",
          problem: null,
          fields: [
            { key: "button", value: actionData.button, type: "string" },
            { key: "value", value: actionData.value, type: "string" },
            { key: "values", value: JSON.stringify(actionData.values, null, 2), type: "json" },
            { key: "notes", value: JSON.stringify(actionData.notes, null, 2), type: "json" },
            { key: "note", value: actionData.note, type: "string" },
          ],
        },
      },
    ],
  },
];

export const answerReviewViewStates = answerReviewViewColumns.flatMap((column) => column.frames);
