import { z } from 'zod';

import { createSessionActivityProbe, type SessionActivityOptions } from '../opencode/session-activity.js';
import type { ManagedOpenCodeLaunch } from '../opencode/launch-contract.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { JsonValue } from '../shared/json-values.js';
import { IntakeError } from './intake.js';
import { checkpointMoveImport, managedMoveDatabase } from './move-durability.js';
import type { MoveSessionAccess } from './move-participant.js';

const inboxSchema = z.object({ data: z.array(z.unknown()) });
const metadataSchema = z.object({ openchamber: z.object({ goal: z.object({ status: z.string() }) }) });

export function createOpenCodeMoveAccess(options: SessionActivityOptions & {
  queue: {
    load: () => Promise<void>;
    sessionSnapshot: (id: string) => { items: readonly object[]; sendingId: string | null };
  };
  hasPendingRequests: (id: string) => boolean;
  hasPendingSharedPage: (id: string) => Promise<boolean>;
  readMetadata: (id: string) => Promise<SessionMetadata | null | undefined>;
  ownsOpenCode: () => boolean;
  getManagedLaunch: () => ManagedOpenCodeLaunch | null;
}): Pick<MoveSessionAccess, 'openCode' | 'assertIdle' | 'prepareImportDurability'> {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders, queue, hasPendingRequests, hasPendingSharedPage, readMetadata, ownsOpenCode } = options;
  const activity = createSessionActivityProbe(options);
  const openCode = async (method: string, route: string, body?: JsonValue) => {
    if (!ownsOpenCode()) throw new IntakeError('move_needs_managed_opencode', 'Session moves need the OpenCode server managed by OpenChamber', 409);
    const [pathname, query] = route.split('?', 2);
    const url = new URL(buildOpenCodeUrl(pathname ?? route, ''));
    if (query) url.search = query;
    const headers = { accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      init.headers = { ...headers, 'content-type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    if (method !== 'POST') init.signal = AbortSignal.timeout(15_000);
    const response = await fetch(url, init);
    const value: JsonValue = await response.json().catch(() => null);
    return { status: response.status, body: value };
  };
  return {
    openCode,
    prepareImportDurability: async () => {
      if (!ownsOpenCode()) throw new IntakeError('move_needs_managed_opencode', 'Session moves need the OpenCode server managed by OpenChamber', 409);
      const launch = options.getManagedLaunch();
      const file = launch && await managedMoveDatabase(launch).catch(() => null);
      if (!file || options.getManagedLaunch() !== launch) {
        throw new IntakeError('import_failed', 'The destination could not locate its managed OpenCode database. Check its OpenCode installation and database settings before moving again.', 503);
      }
      return (id, operation, digest) => {
        try {
          if (options.getManagedLaunch() !== launch) throw new Error('Managed OpenCode was replaced');
          checkpointMoveImport(file, id, operation, digest);
        } catch {
          throw new IntakeError('import_failed', 'The destination could not save the imported session durably', 503);
        }
      };
    },
    assertIdle: async (id) => {
      if (await hasPendingSharedPage(id)) {
        throw new IntakeError('session_waiting_shared_page', 'This session is waiting for an answer to a shared page. Move it after the answer arrives.', 409);
      }
      const [active, jobs, inbox, metadata] = await Promise.all([
        activity.fetchActiveSessionStatuses(),
        activity.fetchRunningBackgroundJobs(id),
        openCode('GET', `/api/session/${encodeURIComponent(id)}/inbox`),
        readMetadata(id),
        queue.load(),
      ]);
      const queued = inboxSchema.safeParse(inbox.body).data?.data;
      const state = queue.sessionSnapshot(id);
      if (!active || !jobs || !queued || inbox.status !== 200) throw new IntakeError('session_busy', 'The session must be idle before it can move');
      if (Object.hasOwn(active, id) || jobs.length > 0 || queued.length > 0 || state.items.length > 0 || state.sendingId !== null || hasPendingRequests(id)
        || metadataSchema.safeParse(metadata).data?.openchamber.goal.status === 'active') {
        throw new IntakeError('session_busy', 'Finish the session’s current turn, queue or goal before moving it');
      }
    },
  };
}
