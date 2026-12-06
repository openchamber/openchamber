import { z } from 'zod';

import type { SharePlanStep } from './page';

export const MAX_REPLY_LENGTH = 8_000;
const EXCERPT_LENGTH = 200;

export const messageAnswerSchema = z.object({ reply: z.string() });

export const planAnswerSchema = z.object({ comments: z.array(z.object({ stepId: z.string(), text: z.string() })) });

export type PlanComments = Readonly<Record<string, string>>;

export type PlanSummaryText = {
  none: string;
  one: (step: number, excerpt: string) => string;
  many: (count: number, steps: string, excerpt: string) => string;
};

export const answerExcerpt = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  const characters = Array.from(flat);
  return characters.length > EXCERPT_LENGTH ? `${characters.slice(0, EXCERPT_LENGTH - 1).join('').trimEnd()}…` : flat;
};

export function messageAnswer(reply: string): { data: { reply: string }; summary: string } | null {
  const text = reply.trim();
  return text ? { data: { reply: text }, summary: answerExcerpt(text) } : null;
}

export function planAnswer(steps: readonly SharePlanStep[], comments: PlanComments, text: PlanSummaryText) {
  const commented = steps.flatMap((step, index) => {
    const comment = comments[step.id]?.trim();
    return comment ? [{ stepId: step.id, text: comment, number: index + 1 }] : [];
  });
  const [first] = commented;
  const summary = !first ? text.none
    : commented.length === 1 ? text.one(first.number, answerExcerpt(first.text))
      : text.many(commented.length, commented.map(({ number }) => number).join(', '), answerExcerpt(first.text));
  return { data: { comments: commented.map(({ stepId, text: comment }) => ({ stepId, text: comment })) }, summary };
}

type Translate = (key: 'shareDocument.plan.noComments' | 'shareDocument.plan.summaryOne' | 'shareDocument.plan.summaryMany', params?: Record<string, string | number>) => string;

export const planSummaryText = (t: Translate): PlanSummaryText => ({
  none: t('shareDocument.plan.noComments'),
  one: (step, excerpt) => t('shareDocument.plan.summaryOne', { step, excerpt }),
  many: (count, steps, excerpt) => t('shareDocument.plan.summaryMany', { count, steps, excerpt }),
});
