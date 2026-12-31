import { z } from 'zod';
import { binding } from '../../native.js';
import type { createTurnDurationRecorder as Create } from '../../../contracts/lib/openchamber-sessions/turn-duration.js';

const event = z.union([
  z.object({ type: z.literal('server.connected') }),
  z.object({ type: z.string(), created: z.number(), properties: z.looseObject({ sessionID: z.string().min(1) }) }),
]);
const consume = binding<(starts: Map<string, number>, row: z.output<typeof event>, child: (id: string) => boolean | undefined) =>
  { endedAt: number; durationMs: number } | undefined>('core.turnDuration');
export const createTurnDurationRecorder: typeof Create = ({ persistSessionMetadataPatch, isChildSession }) => {
  const starts = new Map<string, number>();
  return {
    processPayload(payload, directory = '') {
      const row = event.safeParse(payload).data;
      if (!row) return;
      const turn = consume(starts, row, isChildSession);
      if (!turn || !('properties' in row)) return;
      const save = persistSessionMetadataPatch(row.properties.sessionID, { openchamber: { turn } }, { directory });
      void Promise.resolve(save).catch(error => console.warn('[turn-duration] could not record a turn length:', error?.message ?? error));
    },
  };
};
