import { z } from 'zod';
import type { readCommandPosition as Read } from '../../../contracts/lib/openchamber-sessions/command-position.js';

export const commandPositionSchema = z.object({ after: z.string().min(1).nullable(), pending: z.array(z.string()) });
export const readCommandPosition: typeof Read = async (client, sessionID) => {
  try {
    const inbox = await client.session.inbox.list({ sessionID });
    const pending = inbox.map(item => item.id);
    const latest = await client.message.list({ sessionID, limit: 1, order: 'desc' });
    return { after: latest.data[0]?.id ?? null, pending };
  } catch (error) {
    console.warn(`[OpenChamberSessions] could not read where a command lands in ${sessionID}; its answer may stay quiet:`,
      error instanceof Error ? error.message : error);
    return undefined;
  }
};
