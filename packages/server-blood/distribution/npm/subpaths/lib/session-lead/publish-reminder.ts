import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { archivedWithOverlay } from '../session-index/index.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { openDigest, readLead } from './metadata.js';
import type * as API from '../../../contracts/lib/session-lead/publish-reminder.js';
export type * from '../../../contracts/lib/session-lead/publish-reminder.js';

export const PUBLISH_REMINDER_SOURCE = 'openchamber-publish-reminder';
const reminder = z.object({ source: z.literal(PUBLISH_REMINDER_SOURCE) });
const external = z.union([
  z.object({ schedule: z.object({ id: z.string() }) }),
  z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: z.string() }) }) }),
]);
const answer = z.union([
  z.object({ openchamberLeadAnswer: z.object({}) }),
  z.object({ openchamberUiBlockAnswer: z.object({}) }),
  z.object({ source: z.literal('openchamber-page-answer'), outcome: z.enum(['answered', 'declined']) }),
]);
export const isTurnInput: typeof API.isTurnInput = ({ type }) => type === 'user' || type === 'synthetic';
export const isPublishReminder: typeof API.isPublishReminder = ({ metadata }) => reminder.safeParse(metadata).success;
export const isFromUser: typeof API.isFromUser = ({ type, metadata }) =>
  type === 'user' ? !external.safeParse(metadata).success : answer.safeParse(metadata).success;
export const publishReminderText = binding<typeof API.publishReminderText>('core.publishText');
type Questions = NonNullable<ReturnType<typeof openDigest>>['questions'];
const missed = binding<(mark: number, turns: readonly API.UnseenTurn[], questions: Questions) => string | null>('core.publishMissed');
export const createPublishReminder: typeof API.createPublishReminder = ({ client, readSessionMetadata, readArchiveOverlay }) =>
  async (sessionID, directory, end, turns, stop) => {
    const options = { signal: AbortSignal.any([stop, AbortSignal.timeout(15000)]) };
    const session = await client(directory).session.get({ sessionID }, options);
    const lead = readLead(await readSessionMetadata(sessionID, { directory }), session.parentID);
    if (!lead) return;
    const text = missed(lead.at, turns, openDigest(lead)?.questions ?? []);
    if (!text) return;
    if (session.revert || archivedWithOverlay(sessionID, session.time.archived ?? null, await readArchiveOverlay()) != null) return;
    const stamp = (BigInt((end.time?.created ?? 0) + 1) << 12n).toString(16).padStart(12, '0').slice(-12);
    const id = `msg_${stamp}${createHash('sha256').update(end.id).digest('hex').slice(0, 14)}`;
    await client(directory).session.synthetic({
      sessionID, id, delivery: 'queue', resume: true, metadata: { source: PUBLISH_REMINDER_SOURCE }, text,
    }, options).catch(error => {
      const fields = controlErrorFields(error);
      const code = fields?._tag ?? fields?.status ?? fields?.statusCode;
      if (code !== 409 && code !== 'ConflictError') throw error;
    });
  };
