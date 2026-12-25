import { isString } from '../shared/guards.js';

export interface AssistReplies {
  replies: string[];
  quote: string;
  asked: boolean;
}

interface GeneratedReplies {
  replies?: unknown;
  quote?: unknown;
}

export const NO_REPLIES: AssistReplies = { replies: [], quote: '', asked: false };

const MAX_REPLIES = 3;
const REPLY_CHAR_LIMIT = 500;
const QUOTE_CHAR_LIMIT = 600;

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

const spoken = (text: string) => flat(text.replace(/[*_`~]/g, ''));

const isSendable = (reply: string) => reply !== '' && reply.length <= REPLY_CHAR_LIMIT && !reply.startsWith('/');

const withoutFences = (text: string) => text.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\1[ \t]*$|$(?![\s\S]))/gm, '\n');

export function readReplies(generated: GeneratedReplies | null, answer: string): AssistReplies {
  const listed: unknown[] = Array.isArray(generated?.replies) ? generated.replies : [];
  const quote = isString(generated?.quote) ? generated.quote.trim() : '';
  const limit = quote ? MAX_REPLIES : 1;
  const replies = [...new Set(listed.filter(isString).map(flat).filter(isSendable))].slice(0, limit);
  const question = spoken(quote);
  if (!question) return { replies, quote: '', asked: false };
  const isAskedAloud = spoken(withoutFences(answer)).includes(question);
  if (!isAskedAloud && spoken(answer).includes(question)) return NO_REPLIES;
  return { replies, quote: isAskedAloud && quote.length <= QUOTE_CHAR_LIMIT ? quote : '', asked: true };
}
