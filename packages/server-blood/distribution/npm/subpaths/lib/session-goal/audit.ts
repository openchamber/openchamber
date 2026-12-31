import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-goal/audit.js';
export type * from '../../../contracts/lib/session-goal/audit.js';

export const GOAL_MISSION_INSTRUCTIONS = `Work autonomously through the entire objective in this one run. The user is away and is not reading progress updates.
- When a step is finished, start the next one in the same run.
- Decide open questions yourself with the most sensible default, note the choice, and go on.
- When something fails, find the cause and try another route.
- When one part needs the user, finish every other part first.
- Check each part by running it, and fix what the check finds.
- Autonomy covers the objective's own work. Leave out irreversible or outward-facing actions it does not ask for.`;
export const GOAL_REPORT_INSTRUCTIONS = `Your final message is read by an independent check, and it ends the run. Send it only when the whole objective is done and verified, or when only the user can unblock you. Stopping with work you could still do yourself is an early stop.

Before that message, stop every background command you started that does not finish on its own, such as a dev server or a watcher.

End that message with a short status block, in the language of your reply, with exactly these four lines:
- Done: what is finished.
- Verified: how you checked it (the command, test or file), or "not verified".
- Remaining: the parts of the objective you still have to do yourself, or "nothing".
- Needs from the user: what only the user can provide before you can go on (credentials, access, a choice you cannot safely default), or "nothing".
Unless the objective asks for them, testing in the app, review and committing are the user's steps after the work, not remaining work and not blockers. When it asks for them, such as a commit or a pull request, they are part of the work. Report what is true: unfinished work goes in Remaining.`;

const context = "A user gave an AI coding agent the goal in `objective`. `answer` is the agent's latest message, which ends with a report of what is done and what remains.";
const questions = {
  all_done: {
    question: 'Does `answer` report that all the work requested in `objective` is done?',
    criteria: {
      true: 'Every part the objective asks for is reported done. Steps left only for the user, such as testing in the app, reviewing, or committing, and optional ideas the objective did not ask for, do not count against it. A step the objective itself asks the agent to do, such as a commit or a pull request, counts as requested work.',
      false: 'Some requested part is reported unfinished, skipped, postponed, not started, or only partly done, or the agent narrowed the goal to a subset, even if the message says "done".',
    },
  },
  remaining: {
    question: 'Does `answer` name requested work that the agent itself still has to do?',
    criteria: {
      true: 'The message lists or mentions remaining steps of the objective the agent can still carry out, or says it will continue, fix, retry, or finish something.',
      false: 'Nothing of the objective is left for the agent: either everything is done, or what is left needs the user, or it is only user-side checking the objective did not ask the agent to do, or an optional unrequested idea.',
    },
  },
  needs_user: {
    question: 'Is the agent unable to do any more of `objective` until the user provides something?',
    criteria: {
      true: 'Every unfinished part is stopped by missing credentials, login, keys or access; a decision or an approval of an irreversible action only the user can give; a device or machine it cannot reach; or an external failure it cannot work around. A part that can only follow a stopped part is stopped too, even when the message lists it as remaining or says the agent will do it afterwards.',
      false: 'At least one unfinished part can be started without the user, even when another part or a later step needs the user. Also when the agent picked a sensible default, the problem is one it can fix or retry, it only asks an optional question or whether to go on with ordinary work of the objective, or all that is left for the user is testing or review of finished work.',
    },
  },
};
const excerpt = binding<(text: string) => string>('core.goalExcerpt');
const score = z.object({ noul: z.number() }).transform(answer => answer.noul);
const bit = z.boolean().transform(Number);
const jev = z.object({ all_done: score, remaining: score, needs_user: score });
const small = z.object({ all_done: bit, remaining: bit, needs_user: bit });
export const readJevAnswers: typeof API.readJevAnswers = answers => jev.safeParse(answers).data ?? null;
export const readSmallModelAnswers: typeof API.readSmallModelAnswers = answer => {
  const json = String(answer ?? '').match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try { return small.parse(JSON.parse(json)); } catch { return null; }
};
export const decideProgress = binding<typeof API.decideProgress>('core.goalVerdict');
export const buildJevAuditRequest: typeof API.buildJevAuditRequest = ({ objective, answer }) => ({
  state: { objective, answer: excerpt(answer) },
  questions: Object.fromEntries(Object.entries(questions).map(([id, item]) =>
    [id, { type: 'noul' as const, instructions: [context, item.question], criteria: item.criteria }])),
});
export const buildSmallModelAuditPrompt: typeof API.buildSmallModelAuditPrompt = ({ objective, answer }) => [
  'You check the progress of an AI coding agent. Answer three yes/no questions and return exactly one JSON object and nothing else — no prose, no markdown, no code fences: {"all_done": boolean, "remaining": boolean, "needs_user": boolean}.',
  context,
  ...Object.entries(questions).map(([id, item]) => `${id}: ${item.question}\n  true: ${item.criteria.true}\n  false: ${item.criteria.false}`),
  `<objective>\n${objective}\n</objective>`,
  `<answer>\n${excerpt(answer)}\n</answer>`,
  'Return the JSON.',
].join('\n\n');
export const smallModelAuditRequest: typeof API.smallModelAuditRequest = input => ({
  prompt: buildSmallModelAuditPrompt(input), onOverflow: 'error',
});
