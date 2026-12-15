import type { Message } from '@/lib/opencode/model';
import { createLeadRun, leadInput } from './leadConversation';

const AWAY_THRESHOLD_MS = 30 * 60_000;

export type LeadReturn = { awayMinutes: number; turns: number; atLeast: boolean; questions: number };

export const readLeadReturn = (messages: readonly Message[], questions: number, now: number): LeadReturn | null => {
  let ownIndex = messages.length - 1;
  while (ownIndex >= 0 && leadInput(messages[ownIndex]) !== 'human') ownIndex--;
  const since = ownIndex === -1 ? null : messages[ownIndex].time.created;
  let turns = 0;
  let triggered = false;
  const observe = createLeadRun();
  for (let index = ownIndex + 1; index < messages.length; index++) {
    const message = messages[index];
    const input = leadInput(message);
    const background = observe(message, input);
    if (input === 'background' && background) triggered = true;
    else if (message.role === 'assistant' && triggered) {
      turns += 1;
      triggered = false;
    }
  }
  if (turns === 0) return null;
  const from = since ?? messages[0]?.time.created;
  if (from === undefined || now - from <= AWAY_THRESHOLD_MS) return null;
  return { awayMinutes: Math.round((now - from) / 60_000), turns, atLeast: since === null, questions };
};

const durationText = (minutes: number): string => {
  if (minutes < 90) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
};

export const leadReturnText = ({ awayMinutes, turns, atLeast, questions }: LeadReturn): string => [
  `The user is back after ${atLeast ? 'at least ' : 'about '}${durationText(awayMinutes)}.`,
  `Since their last message this session ran ${atLeast ? 'at least ' : ''}${turns === 1 ? '1 turn' : `${turns} turns`} on its own.`,
  'Those turns are in Activity. Do not assume the user has read them.',
  ...(questions > 0 ? [`${questions === 1 ? '1 question waits' : `${questions} questions wait`} on them in the digest.`] : []),
  'Answer from your brief and digest, and restate in this reply whatever they need from those turns.',
].join(' ');
