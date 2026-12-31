import { z } from 'zod';
import { binding } from '../../native.js';
import type { createHiddenSessionRegistry as Create } from '../../../contracts/lib/opencode/hidden-sessions.js';

const hidden = z.object({ metadata: z.object({ hidden: z.literal(true) }) });
const id = z.string().optional().catch(undefined);
const metadata = z.unknown().optional();
const payload = z.object({
  type: z.string().catch(''),
  data: z.object({ id, sessionID: id, metadata, info: z.object({ id, metadata }).optional().catch(undefined) }),
});
const page = z.looseObject({ data: z.array(z.unknown()) });
const active = z.record(z.string(), z.unknown());
const wrapped = z.looseObject({ data: active });
const observe = binding<(ids: Set<unknown>, value: z.infer<typeof payload> | undefined) => boolean>('core.hiddenPayload');
const visible = binding<{
  (ids: Set<unknown>, values: unknown[]): unknown[];
  (ids: Set<unknown>, values: z.infer<typeof active>): z.infer<typeof active>;
}>('core.visibleSessions');
export const createHiddenSessionRegistry: typeof Create = () => {
  const ids = new Set<unknown>();
  return {
    add(id) { if (id) ids.add(id); },
    has: (id, value) => ids.has(id) || hidden.safeParse(value).success,
    isHiddenPayload: value => observe(ids, payload.safeParse(value).data),
    filterSessionList(body) {
      if (Array.isArray(body)) return visible(ids, body);
      const result = page.safeParse(body).data;
      return result ? { ...result, data: visible(ids, result.data) } : body;
    },
    filterActive(body) {
      if (!ids.size) return body;
      const result = wrapped.safeParse(body).data;
      if (result) return { ...result, data: visible(ids, result.data) };
      const rows = active.safeParse(body).data;
      return rows ? visible(ids, rows) : body;
    },
  };
};
