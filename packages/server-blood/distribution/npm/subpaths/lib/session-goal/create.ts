import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import { GOAL_MISSION_INSTRUCTIONS, GOAL_REPORT_INSTRUCTIONS } from './audit.js';
import { GOAL_OBJECTIVE_CHAR_LIMIT as limit, writeObjective } from './objectives.js';
import type * as API from '../../../contracts/lib/session-goal/create.js';
export type * from '../../../contracts/lib/session-goal/create.js';

const marker = '\n\n[… objective trimmed for the auditor — the full prompt was delivered in the chat message …]\n\n';
const shorten = binding<(text: string, marker: string, max: number) => string>('core.goalExcerpt');
const initial = binding<(now: number, id: string, objective: string, file: boolean, budget?: number | null) =>
  API.CreatedSessionGoal>('core.goalNew');
const instructions = `You distill a large task description into the COMPLETION CRITERIA a progress auditor will judge against.
Return ONLY the criteria text — no preamble, no headers, no markdown fences.
Capture: the end goals, what must exist and work when the task is fully done, and how each major part is verified. Omit implementation steps.
Preserve verbatim any file paths, commands, and identifiers that define the task.
Stay under 4000 characters.
Write in the same language as the task text.`;
export const buildGoalIntroText: typeof API.buildGoalIntroText = budget => {
  const extra = budget ? ` A token budget of ${budget} tokens applies to this goal.` : '';
  return `<system-reminder>
Goal mode is active for this session. The user message above defines the goal objective.${extra}

${GOAL_MISSION_INSTRUCTIONS}

${GOAL_REPORT_INSTRUCTIONS}
</system-reminder>`;
};
export const createSessionGoal: typeof API.createSessionGoal = async ({
  sessionID, directory, objective, tokenBudget, providerID, modelID, onWarning, persistSessionGoal,
}) => {
  const warn: NonNullable<API.CreateSessionGoalInput['onWarning']> = onWarning ?? ((message, cause) => {
    console.warn(`[session-goal] ${message}:`, (hasProperties(cause) ? cause.message : undefined) || cause);
  });
  let text = String(objective ?? '').trim();
  if (!text) throw new Error('goal objective is required');
  if (text.length > limit) {
    let distilled: string | undefined;
    try {
      const { generateSmallModelText } = await import('../small-model/index.js');
      const response = await generateSmallModelText({
        prompt: text, system: instructions, directory, preferredProviderID: providerID, preferredModelID: modelID,
      });
      distilled = response?.text.trim();
    } catch (error) { warn('goal objective distillation failed', error); }
    text = distilled ? distilled.slice(0, limit) : shorten(text, marker, limit);
  }
  let saved = false;
  try {
    await writeObjective(sessionID, text);
    saved = true;
  } catch (error) { warn('goal objective file write failed, falling back to inline', error); }
  const now = Date.now();
  const goal = initial(now, now.toString(36) + Math.random().toString(36).slice(2, 8), text, saved, tokenBudget);
  if (!persistSessionGoal) throw new Error('goal mode needs a session metadata store to save the goal in');
  await persistSessionGoal(sessionID, directory, goal);
  return goal;
};
