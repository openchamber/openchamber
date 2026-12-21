import { expect, test } from 'bun:test';
import type { JsonValue } from '@/lib/opencode/model';
import { buildShareRendererDocument } from '@/share-document/page';
import { sharePageForm } from '../questions';
import { answerRows, previewProgram } from './answerRows';

const labels = { action: 'Action', reply: 'Reply', summary: 'Summary', note: 'Note' };
const answered = (data: JsonValue, summary = 'Sent') => ({ answer: { data, submittedAt: 1, summary }, answerSummary: summary });

test('matches fields by name in document order across skipped questions and pending recipients', () => {
  const ui = 'root = Stack([Input("first", "Which day?"), Input("second", "Why?")])';
  const html = buildShareRendererDocument({ page: { title: 'Plan', ui, expectAnswer: true }, bundle: '' });
  const form = sharePageForm(previewProgram(html) ?? '');
  const rows = answerRows({ kind: 'questionnaire', plan: null, recipients: [
    answered({ values: { second: 'Travel' }, notes: { first: 'Flexible' } }),
    { answer: null, answerSummary: null },
    answered({ values: { first: ['Friday', 'Saturday'] }, note: 'Thanks' }),
  ] }, form, labels);
  expect(rows.map((row) => row.label)).toEqual(['Which day?', 'Why?', 'Note']);
  expect(rows[0].cells).toMatchObject([{ value: '', note: 'Flexible' }, null, { value: 'Friday, Saturday' }]);
  expect(rows[1].cells).toMatchObject([{ value: 'Travel' }, null, null]);
});

test('shows approvals and comments on the right plan step, and preserves raw HTML fields', () => {
  const rows = answerRows({ kind: 'plan', plan: [{ id: 'two', title: 'Release', detail: null }], recipients: [
    answered({ comments: [] }, 'Approved'),
    answered({ comments: [{ stepId: 'two', text: 'Wait' }] }),
  ] }, null, labels);
  expect(rows).toMatchObject([
    { label: '1. Release', cells: [null, { value: 'Wait' }] },
    { label: 'Summary', cells: [{ value: 'Approved' }, null] },
  ]);
  expect(answerRows({ kind: 'questionnaire', plan: null, recipients: [answered({ choice: false })] }, null, labels)[0])
    .toMatchObject({ label: 'choice', cells: [{ value: 'false' }] });
});
