import { binding } from '../../native.js';
import { renderActivity } from './activity.js';
import type * as Prompt from '../../../contracts/lib/session-assist/prompt.js';

export const buildAssistSystemPrompt = binding<typeof Prompt.buildAssistSystemPrompt>('core.assistSystem');
const build = binding<(...args: [...Parameters<typeof Prompt.buildAssistPrompt>, typeof renderActivity]) =>
  ReturnType<typeof Prompt.buildAssistPrompt>>('core.assistPrompt');
export const buildAssistPrompt: typeof Prompt.buildAssistPrompt = (turns, targets, budget) => build(turns, targets, budget, renderActivity);
