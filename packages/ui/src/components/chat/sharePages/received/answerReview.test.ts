import { describe, expect, test } from 'bun:test';

import { reviewAnswer } from './answerReview';

const text = { none: 'No comments', one: (step: number, excerpt: string) => `${step}. ${excerpt}`, many: (count: number, numbers: string, excerpt: string) => `${count} on ${numbers}: ${excerpt}` };

const plan = { format: 'plan' as const, text: 'Plan', summary: null, steps: [{ id: 's1', title: 'Move the index', detail: null }, { id: 'db', title: 'Migrate', detail: null }] };

describe('an account answer shown before it is signed', () => {
  test('a message shows and signs the whole reply, never the page\'s own summary', () => {
    const long = `Sushi. ${'More detail. '.repeat(80)}`;
    const review = reviewAnswer({ format: 'message', text: 'Lunch?', summary: null }, { reply: long, extra: 'hidden' }, 'Pizza', text);
    expect(review).toMatchObject({ kind: 'message', reply: long.trim(), data: { reply: long.trim() }, problem: null });
    expect(review.summary.endsWith('…')).toBe(true);
    expect(Array.from(review.summary)).toHaveLength(200);
  });

  test('a plan shows each commented step by number and title, and signs only those comments', () => {
    expect(reviewAnswer(plan, { comments: [{ stepId: 'db', text: 'Not before Friday' }], approve: true }, 'Looks fine', text)).toEqual({
      kind: 'plan',
      comments: [{ number: 2, title: 'Migrate', text: 'Not before Friday' }],
      data: { comments: [{ stepId: 'db', text: 'Not before Friday' }] },
      summary: '2. Not before Friday',
      problem: null,
    });
  });

  test('a plan answer naming a step the plan lacks is shown as raw data', () => {
    const data = { comments: [{ stepId: 'ghost', text: 'Approve' }] };
    expect(reviewAnswer(plan, data, 'Approve', text)).toMatchObject({ kind: 'data', data, summary: 'Approve' });
  });

  test('any other page shows every field it signs, nested ones as JSON', () => {
    const data = { button: 'Approve', flag: 'true', on: true, values: { pick: ['a', 'b'] }, count: 2 };
    expect(reviewAnswer({ format: 'ui', text: 'root = Card([])', summary: null }, data, ' Approve ', text)).toEqual({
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
