import { z } from 'zod';
import { binding } from '../../native.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { archivedWithOverlay } from '../session-index/index.js';
import { noticeWhenSent } from '../opencode-trust/fetch-guard.js';
import { createMessageId } from '../dispatch-results/message.js';
import { openDigest, readLead } from './metadata.js';
import type * as API from '../../../contracts/lib/session-lead/runtime.js';
export type * from '../../../contracts/lib/session-lead/runtime.js';

export const SLEEP_COMPACTION_MIN_TOKENS = 200_000;
export const sleepSummaryText = binding<typeof API.sleepSummaryText>('lead.sleepSummaryText');
const metadata = z.object({ openchamber: z.object({ kind: z.enum(['workflow-agent', OPERATOR_CHILD_KIND]), parentID: z.string() }) });
const type = z.string();
const event = z.object({
  type: z.enum(['session.idle', 'session.deleted', 'session.status', 'session.created', 'session.archived']),
  properties: z.object({
    sessionID: type.min(1), status: z.object({ type }).optional(),
    info: z.object({ parentID: type.optional(), metadata: metadata.optional().catch(undefined) }).optional(),
  }),
});
const count = z.number().catch(0);
const tokens = z.object({ input: count, output: count, reasoning: count, cache: z.object({ read: count, write: count }).catch({ read: 0, write: 0 }) });
const stamp = z.number().optional().catch(undefined);
const time = z.object({ created: stamp, completed: stamp }).optional().catch(undefined);
const schemas = {
  event,
  context: z.array(z.object({ type, tokens: tokens.optional(), time }).passthrough()),
  active: z.record(type, z.unknown()),
  compactions: z.array(z.object({ type, id: type.optional(), status: type.optional() }).passthrough()),
  session: z.object({ revert: z.unknown().optional(), time: z.object({ archived: z.number().nullish() }).optional() }),
};
function transport({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, requestDeadline = () => AbortSignal.timeout(10_000) }: API.SessionLeadRuntimeOptions) {
  async function request(route: string, directory: string, init: RequestInit = {}, sent?: () => void) {
    const signal = init.signal ?? requestDeadline();
    const timeout = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    const options = { ...init, signal, headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders(),
    } };
    const response = await Promise.race([fetchImpl(buildOpenCodeUrl(route, ''), sent ? noticeWhenSent(options, sent) : options), timeout]);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`OpenCode answered ${response.status} for ${route}`);
    }
    return unwrapOpenCodeResponse(await response.json());
  }
  return { request, requestDeadline, encodeURIComponent, openDigest, readLead, createMessageId, archivedWithOverlay, ...schemas, SLEEP_COMPACTION_MIN_TOKENS };
}
const create = binding<(options: API.SessionLeadRuntimeOptions, api: ReturnType<typeof transport>) => ReturnType<typeof API.createSessionLeadRuntime>>('lead.sleepRuntime');
export const createSessionLeadRuntime: typeof API.createSessionLeadRuntime = options => create({
  ...options, now: options.now ?? Date.now, setTimer: options.setTimer ?? setTimeout, clearTimer: options.clearTimer ?? clearTimeout,
  warn: options.warn ?? ((...args) => console.warn(...args)), readSettings: options.readSettings ?? (async () => ({})),
}, transport(options));
