import type { JsonValue } from '@/lib/opencode/model';
import type { SharePageGroup, ShareRecipient } from '@/lib/share-pages/api';
import { isRecord } from '@/lib/utils';
import { planAnswerSchema } from '@/share-document/authoredAnswers';
import { SHARE_PAGE_DATA_ID, sharePageDataSchema } from '@/share-document/page';
import { uiBlockAnswerData } from '../../uiBlocks/answer';
import type { PageQuestions } from '../received/answerReview';

export function previewProgram(html: string): string | null {
  const tag = `<script type="application/json" id="${SHARE_PAGE_DATA_ID}">`;
  const start = html.indexOf(tag);
  if (start < 0) return null;
  const end = html.indexOf('</script>', start);
  if (end < 0) return null;
  try {
    const page = sharePageDataSchema.safeParse(JSON.parse(html.slice(start + tag.length, end))).data;
    return page && 'ui' in page ? page.ui : null;
  } catch {
    return null;
  }
}

type Cell = { value: string; note?: string };
type Row = { label: string; cells: Array<Cell | null> };
type Labels = { action: string; summary: string; note: string; reply: string };

const display = (value: JsonValue) => isRecord(value) ? JSON.stringify(value, null, 2) : String(value);

export function answerRows(group: Pick<SharePageGroup, 'plan' | 'kind'> & {
  recipients: Pick<ShareRecipient, 'answer' | 'answerSummary'>[];
}, form: PageQuestions | null, labels: Labels): Row[] {
  const rows = new Map<string, Row>();
  const put = (key: string, label: string, index: number, value: string, note?: string) => {
    const row = rows.get(key) ?? { label, cells: group.recipients.map(() => null) };
    row.cells[index] = { value, note };
    rows.set(key, row);
  };
  const questions = new Map(form?.fields.map((field) => [field.name, field.label || field.name]));
  const steps = new Map(group.plan?.map((step, i) => [step.id, `${i + 1}. ${step.title}`]));
  const order = ['action', ...Array.from(questions.keys(), (name) => `field:${name}`), ...Array.from(steps.keys(), (id) => `step:${id}`)];
  group.recipients.forEach(({ answer, answerSummary }, index) => {
    if (!answer) {
      if (answerSummary) put('summary', labels.summary, index, answerSummary);
      return;
    }
    const { data, summary } = answer;
    const ui = uiBlockAnswerData.safeParse(data).data;
    if (ui) {
      if (ui.button && form?.buttonCount !== 0) put('action', labels.action, index, ui.value ? `${ui.button} · ${ui.value}` : ui.button);
      const names = new Set([...Object.keys(ui.values), ...Object.keys(ui.notes ?? {})]);
      for (const name of names) {
        const value = ui.values[name];
        put(`field:${name}`, questions.get(name) ?? name, index, Array.isArray(value) ? value.join(', ') : value ?? '', ui.notes?.[name]);
      }
      if (ui.note) put('note', labels.note, index, ui.note);
      if (names.size || ui.note || (ui.button && form?.buttonCount !== 0)) return;
    }
    const plan = group.kind === 'plan' && planAnswerSchema.safeParse(data).data;
    if (plan) {
      for (const comment of plan.comments) {
        put(`step:${comment.stepId}`, steps.get(comment.stepId) ?? comment.stepId, index, comment.text);
      }
      if (plan.comments.length === 0) put('summary', labels.summary, index, summary);
      return;
    }
    if (isRecord(data) && !Array.isArray(data) && Object.keys(data).length) {
      for (const [key, value] of Object.entries(data)) {
        put(`key:${key}`, group.kind === 'message' && key === 'reply' ? labels.reply : key, index, display(value));
      }
      if (group.kind === 'message') return;
    } else if (data !== null) {
      put('action', labels.action, index, display(data));
    }
    put('summary', labels.summary, index, summary);
  });
  const result: Row[] = [];
  for (const key of order) {
    const row = rows.get(key);
    if (row) result.push(row);
    rows.delete(key);
  }
  return [...result, ...rows.values()];
}
