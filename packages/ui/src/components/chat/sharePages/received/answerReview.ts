import type { JsonValue } from '@/lib/opencode/model';
import { MAX_ANSWER_DATA_LENGTH, MAX_ANSWER_SUMMARY_LENGTH } from '@/lib/received-pages/answerLimits';
import type { ReceivedPage } from '@/lib/received-pages/api';
import { messageAnswer, messageAnswerSchema, planAnswer, planAnswerSchema, type PlanSummaryText } from '@/share-document/authoredAnswers';

import { pageAnswerNamesButton, uiBlockAnswerData } from '../../uiBlocks/answer';
import type { BlockField } from '../../uiBlocks/catalog';

export type ReviewField = { key: string; value: string; type: 'string' | 'scalar' | 'json' };

export type ReviewRow = { label: string | null; value: string; note: string | null };

export type PageQuestions = { fields: BlockField[]; buttonCount: number };

export type AnswerProblem = 'empty-summary' | 'summary-too-long' | 'data-too-large';

type Signed = { data: JsonValue; summary: string; problem: AnswerProblem | null; fields: ReviewField[] };

export type AnswerReview = Signed & (
  | { kind: 'message'; reply: string }
  | { kind: 'plan'; comments: { number: number; title: string; text: string }[] }
  | { kind: 'form'; rows: ReviewRow[]; note: string | null }
  | { kind: 'data' }
);

const isRecord = (value: JsonValue): value is { [key: string]: JsonValue } => value !== null && typeof value === 'object' && !Array.isArray(value);

const fieldOf = (key: string, value: JsonValue): ReviewField => (
  typeof value === 'string' ? { key, value, type: 'string' }
    : value !== null && typeof value === 'object' ? { key, value: JSON.stringify(value, null, 2), type: 'json' }
      : { key, value: JSON.stringify(value), type: 'scalar' }
);

const problemOf = (data: JsonValue, summary: string): AnswerProblem | null => {
  if (!summary.trim()) return 'empty-summary';
  if (summary.length > MAX_ANSWER_SUMMARY_LENGTH) return 'summary-too-long';
  return JSON.stringify(data).length > MAX_ANSWER_DATA_LENGTH ? 'data-too-large' : null;
};

const signed = (data: JsonValue, summary: string): Signed => {
  const snapshot: JsonValue = JSON.parse(JSON.stringify(data));
  const fields = isRecord(snapshot) ? Object.entries(snapshot).map(([key, value]) => fieldOf(key, value)) : [fieldOf('', snapshot)];
  return { data: snapshot, summary, problem: problemOf(snapshot, summary), fields };
};

const textOf = (value: string | string[] | undefined) => (Array.isArray(value) ? value.join(', ') : value?.trim() ?? '');

function formRows(data: JsonValue, form: PageQuestions): { rows: ReviewRow[]; note: string | null } | null {
  const answer = uiBlockAnswerData.safeParse(data);
  if (!answer.success) return null;
  const { button, value, values, notes, note } = answer.data;
  const rows: ReviewRow[] = [];
  if (button && pageAnswerNamesButton(form.buttonCount, form.fields.length)) {
    rows.push({ label: null, value: value ? `${button} · ${value}` : button, note: null });
  }
  for (const field of form.fields) {
    const text = textOf(values[field.name]);
    const fieldNote = notes?.[field.name]?.trim() || null;
    if (text || fieldNote) rows.push({ label: field.label, value: text, note: fieldNote });
  }
  return { rows, note: note?.trim() || null };
}

export function reviewAnswer(source: ReceivedPage['source'], data: JsonValue, frameSummary: string, planText: PlanSummaryText, form: PageQuestions | null = null): AnswerReview {
  if (source?.format === 'message') {
    const reply = messageAnswerSchema.safeParse(data).data?.reply;
    const answer = reply === undefined ? null : messageAnswer(reply);
    if (answer) return { kind: 'message', reply: answer.data.reply, ...signed(answer.data, answer.summary) };
  }
  if (source?.format === 'plan' && source.steps) {
    const steps = source.steps.map((step) => ({ id: step.id, title: step.title, detail: step.detail }));
    const comments = planAnswerSchema.safeParse(data).data?.comments;
    const known = comments?.every((comment) => steps.some((step) => step.id === comment.stepId));
    if (comments && known) {
      const answer = planAnswer(steps, Object.fromEntries(comments.map(({ stepId, text }) => [stepId, text])), planText);
      const shown = answer.data.comments.map(({ stepId, text }) => {
        const index = steps.findIndex((step) => step.id === stepId);
        return { number: index + 1, title: steps[index]?.title ?? stepId, text };
      });
      return { kind: 'plan', comments: shown, ...signed(answer.data, answer.summary) };
    }
  }
  const snapshot = signed(data, frameSummary.trim());
  const asked = source?.format === 'ui' && form ? formRows(snapshot.data, form) : null;
  return asked ? { kind: 'form', ...asked, ...snapshot } : { kind: 'data', ...snapshot };
}
