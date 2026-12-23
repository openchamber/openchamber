import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import { archivedWithOverlay, type ArchiveOverlay } from '../session-index/index.js';
import { answeredKey, openDigest, readLead } from './metadata.js';

export const PUBLISH_REMINDER_SOURCE = 'openchamber-publish-reminder';
const SEND_TIMEOUT_MS = 15_000;

const startedElsewhere = z.union([
  z.object({ schedule: z.object({ id: z.string() }) }),
  z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: z.string() }) }) }),
]);
const userAnswer = z.union([
  z.object({ openchamberLeadAnswer: z.object({}) }),
  z.object({ openchamberUiBlockAnswer: z.object({}) }),
  z.object({ source: z.literal('openchamber-page-answer') }),
]);
const reminder = z.object({ source: z.literal(PUBLISH_REMINDER_SOURCE) });

export const isTurnInput = ({ type }: { type: string }) => type === 'user' || type === 'synthetic';
export const isPublishReminder = ({ metadata }: { metadata?: unknown }) => reminder.safeParse(metadata).success;
export const isFromUser = ({ type, metadata }: { type: string; metadata?: unknown }) => (
  type === 'user' ? !startedElsewhere.safeParse(metadata).success : userAnswer.safeParse(metadata).success
);

export interface UnseenReply {
  mark: number;
  cards: string[];
  cancelled: boolean;
}

export const publishReminderText = (titles: readonly string[], cancelled: boolean) => [
  'The reply of your last background turn stayed in Activity, so the user has not seen it.',
  cancelled ? 'lead.publish was cancelled: it sends only a final answer written right after it, with no tool call or new message in between.' : '',
  titles.length ? `That turn opened these question cards without telling the user in Chat:\n${titles.map((title) => `- ${title}`).join('\n')}` : '',
  'Call lead.publish as your last tool now, then write what the user must know as a complete reply. If it no longer matters to them, end the turn with one line instead. This reminder comes once.',
].filter(Boolean).join('\n\n');

export const createPublishReminder = ({ client, readSessionMetadata, readArchiveOverlay }: {
  client: (directory: string) => SessionClient;
  readSessionMetadata: (sessionId: string, options: { directory: string }) => Promise<SessionMetadata | null | undefined>;
  readArchiveOverlay: () => Promise<ArchiveOverlay>;
}) => async (sessionID: string, directory: string, { mark, cards, cancelled }: UnseenReply, stop: AbortSignal) => {
  const lead = readLead(await readSessionMetadata(sessionID, { directory }));
  if (!lead || lead.at !== mark) return;
  const titles = (openDigest(lead)?.questions ?? []).filter((card) => cards.includes(answeredKey(card))).map(({ title }) => title);
  if (!cancelled && !titles.length) return;
  const signal = AbortSignal.any([stop, AbortSignal.timeout(SEND_TIMEOUT_MS)]);
  const session = await client(directory).session.get({ sessionID }, { signal });
  if (session.revert || archivedWithOverlay(sessionID, session.time.archived ?? null, await readArchiveOverlay()) != null) return;
  await client(directory).session.synthetic({
    sessionID, delivery: 'steer', resume: true,
    metadata: { source: PUBLISH_REMINDER_SOURCE },
    text: publishReminderText(titles, cancelled),
  }, { signal });
};
