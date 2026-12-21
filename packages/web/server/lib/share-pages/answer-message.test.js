import { describe, expect, it } from 'vitest';

import { buildShareAnswerText } from './answer-message.js';

const planGroup = {
  title: 'Rollout',
  kind: 'plan',
  plan: [{ id: 'db', title: 'Migrate', detail: null }],
};
const answered = (data, summary) => ({ label: 'Yulia', via: 'link', answer: { summary, data, submittedAt: 1 } });

describe('a plan answer in the session', () => {
  it('reads as an approval without changes when no step has a comment', () => {
    const text = buildShareAnswerText(planGroup, answered({ comments: [] }, 'Plan looks good'));
    expect(text).toContain('Summary: "Plan looks good"');
    expect(text).toContain('approved the plan without changes');
    expect(text).not.toContain('Comments by step');
  });

  it('lists the comments by step when there are any', () => {
    const text = buildShareAnswerText(planGroup, answered({ comments: [{ stepId: 'db', text: 'Not before Friday' }] }, 'Comment on step 1'));
    expect(text).toContain('Comments by step:\n- "db" "Migrate": "Not before Friday"');
    expect(text).not.toContain('approved');
  });
});
