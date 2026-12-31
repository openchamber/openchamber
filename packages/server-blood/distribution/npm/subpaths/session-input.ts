import { z } from 'zod';
import type { isFromUser as Check } from '../contracts/lib/session-lead/publish-reminder.js';

const external = z.union([
  z.object({ schedule: z.object({ id: z.string() }) }),
  z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: z.string() }) }) }),
]);
const answer = z.union([
  z.object({ openchamberLeadAnswer: z.object({}) }),
  z.object({ openchamberUiBlockAnswer: z.object({}) }),
  z.object({ source: z.literal('openchamber-page-answer'), outcome: z.enum(['answered', 'declined']) }),
]);
export const isFromUser: typeof Check = ({ type, metadata }) =>
  type === 'user' ? !external.safeParse(metadata).success : answer.safeParse(metadata).success;
