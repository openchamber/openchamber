import { z } from 'zod';

import { createReportFolds } from '@/components/chat/lib/runningStep';
import type { Message } from '@/lib/opencode/model';
import { LEAD_ANSWER_METADATA_KEY } from '@/lib/sessionLead';

const AWAY_THRESHOLD_MS = 30 * 60_000;

const OWN_TURN_SOURCES = new Set(['openchamber-session', 'openchamber-wait', 'openchamber-workflow', 'shell', 'subagent']);

const sourceSchema = z.object({ source: z.string() });

export type LeadReturn = { awayMinutes: number; turns: number; atLeast: boolean; questions: number };

const isOwnMessage = (message: Message): boolean => (
  message.role === 'user' || (message.role === 'synthetic' && message.metadata?.[LEAD_ANSWER_METADATA_KEY] !== undefined)
);

const isAutonomousTurnTrigger = (message: Message): boolean => {
  if (message.role !== 'synthetic') return false;
  const source = sourceSchema.safeParse(message.metadata).data?.source;
  return source !== undefined && OWN_TURN_SOURCES.has(source);
};

export const readLeadReturn = (messages: readonly Message[], questions: number, now: number): LeadReturn | null => {
  let ownIndex = messages.length - 1;
  while (ownIndex >= 0 && !isOwnMessage(messages[ownIndex])) ownIndex--;
  const since = ownIndex === -1 ? null : messages[ownIndex].time.created;
  let turns = 0;
  let triggered = false;
  const foldReport = createReportFolds();
  for (const [index, message] of messages.entries()) {
    const folded = foldReport(message) !== null;
    if (index <= ownIndex) continue;
    if (isAutonomousTurnTrigger(message) && !folded) triggered = true;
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
  'The chat shows each of those as one folded line and the user has not read them, so do not refer to anything written there.',
  ...(questions > 0 ? [`${questions === 1 ? '1 question waits' : `${questions} questions wait`} on them in the digest.`] : []),
  'Answer from your brief and digest, and restate in this reply whatever they need from those turns.',
].join(' ');
