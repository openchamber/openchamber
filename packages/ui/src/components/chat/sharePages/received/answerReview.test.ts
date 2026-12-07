import { describe, expect, test } from 'bun:test';

import { sharePageForm } from '../questions';
import { reviewAnswer } from './answerReview';

const text = { none: 'Plan looks good', one: (step: number, excerpt: string) => `${step}. ${excerpt}`, many: (count: number, numbers: string, excerpt: string) => `${count} on ${numbers}: ${excerpt}` };

const plan = { format: 'plan' as const, text: 'Plan', summary: null, steps: [{ id: 's1', title: 'Move the index', detail: null }, { id: 'db', title: 'Migrate', detail: null }] };

const ui = (program: string) => ({ format: 'ui' as const, text: program, summary: null });

describe('an account answer shown before it is signed', () => {
  test('a message shows and signs the whole reply, never the page\'s own summary', () => {
    const long = `Sushi. ${'More detail. '.repeat(80)}`;
    const review = reviewAnswer({ format: 'message', text: 'Lunch?', summary: null }, { reply: long, extra: 'hidden' }, 'Pizza', text);
    expect(review).toMatchObject({ kind: 'message', reply: long.trim(), data: { reply: long.trim() }, problem: null });
    expect(review.summary.endsWith('…')).toBe(true);
    expect(Array.from(review.summary)).toHaveLength(200);
  });

  test('a plan shows each commented step by number and title, and signs only those comments', () => {
    expect(reviewAnswer(plan, { comments: [{ stepId: 'db', text: 'Not before Friday' }], approve: true }, 'Looks fine', text)).toMatchObject({
      kind: 'plan',
      comments: [{ number: 2, title: 'Migrate', text: 'Not before Friday' }],
      data: { comments: [{ stepId: 'db', text: 'Not before Friday' }] },
      summary: '2. Not before Friday',
      problem: null,
    });
  });

  test('a plan sent without comments is signed as approved', () => {
    expect(reviewAnswer(plan, { comments: [] }, 'No comments', text)).toMatchObject({ kind: 'plan', comments: [], data: { comments: [] }, summary: 'Plan looks good' });
  });

  test('a plan answer naming a step the plan lacks is shown as raw data', () => {
    const data = { comments: [{ stepId: 'ghost', text: 'Approve' }] };
    expect(reviewAnswer(plan, data, 'Approve', text)).toMatchObject({ kind: 'data', data, summary: 'Approve' });
  });

  test('a form shows each question with its answer and the note once, never the Send it added', () => {
    const form = sharePageForm('root = Stack([c])\nc = Card("Pick", [q, n])\nq = Choice("color", ["Blue", "Green"], "Which color?")\nn = Input("why", "Why")');
    const data = { button: 'Send', values: { color: 'Blue', why: '' }, notes: { color: 'darker is fine' }, note: 'thanks' };
    const review = reviewAnswer(ui('program'), data, 'Which color? Blue', text, form);
    expect(review).toMatchObject({
      kind: 'form',
      rows: [{ label: 'Which color?', value: 'Blue', note: 'darker is fine' }],
      note: 'thanks',
      data,
      summary: 'Which color? Blue',
    });
  });

  test('a form answered by one of its own buttons shows that button as the choice', () => {
    const form = sharePageForm('root = Stack([c])\nc = Card("Review", [q, a, b])\nq = Input("why", "Why")\na = Button("Approve")\nb = Button("Reject")');
    const review = reviewAnswer(ui('program'), { button: 'Approve', values: { why: 'ok' } }, 'Approve', text, form);
    expect(review).toMatchObject({ kind: 'form', rows: [{ label: null, value: 'Approve' }, { label: 'Why', value: 'ok' }] });
  });

  test('a form with a single explicit button shows the action and the comment without changing the signed data', () => {
    const program = 'root = Stack([q, a])\nq = Input("comment", "Comment")\na = Button("Approve", "primary", "approved")';
    const data = { button: 'Approve', value: 'approved', values: { comment: 'Ready to ship' } };
    const review = reviewAnswer(ui(program), data, 'Comment: Ready to ship', text, sharePageForm(program));
    expect(review).toMatchObject({
      kind: 'form',
      rows: [{ label: null, value: 'Approve · approved', note: null }, { label: 'Comment', value: 'Ready to ship', note: null }],
      data,
      summary: 'Comment: Ready to ship',
    });
  });

  test('the technical details hold exactly what is signed, nested values as JSON', () => {
    const data = { button: 'Approve', flag: 'true', on: true, values: { pick: ['a', 'b'] }, count: 2 };
    const review = reviewAnswer(ui('root = Card([])'), data, ' Approve ', text);
    expect(review).toEqual({
      kind: 'data',
      fields: [
        { key: 'button', value: 'Approve', type: 'string' },
        { key: 'flag', value: 'true', type: 'string' },
        { key: 'on', value: 'true', type: 'scalar' },
        { key: 'values', value: JSON.stringify({ pick: ['a', 'b'] }, null, 2), type: 'json' },
        { key: 'count', value: '2', type: 'scalar' },
      ],
      data,
      summary: 'Approve',
      problem: null,
    });
  });

  test('an answer past the limits, or without a summary, is held with the reason', () => {
    expect(reviewAnswer(null, { text: 'x'.repeat(16_001) }, 'Long', text).problem).toBe('data-too-large');
    expect(reviewAnswer(null, { pick: 'a' }, '  ', text).problem).toBe('empty-summary');
  });
});
