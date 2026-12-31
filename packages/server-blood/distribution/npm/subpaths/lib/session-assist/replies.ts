import { binding } from '../../native.js';
import type { AssistReplies, readReplies as Read } from '../../../contracts/lib/session-assist/replies.js';

export const NO_REPLIES: AssistReplies = { replies: [], quote: '', asked: false };
const rules = {
  space: /\s+/g,
  marks: /[*_`~]/g,
  fences: /^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1[ \t]*$|$(?![\s\S]))/gm,
};
const read = binding<(generated: Parameters<typeof Read>[0], text: string, syntax: typeof rules, none: AssistReplies) => AssistReplies>('core.readReplies');
export const readReplies: typeof Read = (generated, text) => read(generated, text, rules, NO_REPLIES);
