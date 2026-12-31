import { z } from 'zod';
import { binding } from '../../native.js';
import { unwrapOpenCodeResponse } from './response-envelope.js';
import type * as API from '../../../contracts/lib/opencode/turn-start.js';
export type * from '../../../contracts/lib/opencode/turn-start.js';

const page = z.object({ data: z.array(z.unknown()), cursor: z.object({ next: z.string().nullish() }).nullish() });
type Walk = { start: number | null; cursor?: string };
const more = binding<(state: Walk, input: z.infer<typeof page>) => boolean>('core.turnStart');
export const createTurnStartReader: typeof API.createTurnStartReader = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, timeoutMs = 10000,
}) => {
  async function read(id: string, cursor?: string) {
    const url = buildOpenCodeUrl(`/api/session/${encodeURIComponent(id)}/message`, '');
    const params = new URLSearchParams({ limit: '50' });
    params.set(cursor ? 'cursor' : 'order', cursor || 'desc');
    const response = await fetchImpl(`${url}?${params}`, {
      method: 'GET', headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() }, signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok ? page.safeParse(unwrapOpenCodeResponse(await response.json())).data : null;
  }
  return {
    async readTurnStart(id) {
      const state: Walk = { start: null };
      for (let count = 0; count < 10; count++) {
        const result = await read(id, state.cursor).catch(() => null);
        if (!result) return null;
        if (!more(state, result)) return state.start;
      }
      return null;
    },
  };
};
