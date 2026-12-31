import { z } from 'zod';
import { IntakeError } from '../../machine-intake.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { checkpointMoveImport, managedMoveDatabase } from './move-durability.js';
import type { JsonValue } from '../shared/json-values.js';
import type { MoveSessionAccess } from '../../../contracts/lib/machine-work/move-participant.js';
import type * as API from '../../../contracts/lib/machine-work/opencode-move.js';

const inbox = z.object({ data: z.array(z.unknown()) });
const goal = z.object({ openchamber: z.object({ goal: z.object({ status: z.string() }) }) });
const unsaved = (message: string) => new IntakeError('import_failed', message, 503);
const busy = (message: string) => new IntakeError('session_busy', message);

export const createOpenCodeMoveAccess: typeof API.createOpenCodeMoveAccess = options => {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders, queue, hasPendingRequests, hasPendingSharedPage, readMetadata, getManagedLaunch } = options;
  const activity = createSessionActivityProbe(options);
  function assertManaged() {
    if (!options.ownsOpenCode()) {
      throw new IntakeError('move_needs_managed_opencode', 'Session moves need the OpenCode server managed by OpenChamber');
    }
  }
  const openCode: MoveSessionAccess['openCode'] = async (method, route, body) => {
    assertManaged();
    const [path = route, query] = route.split('?');
    const url = new URL(buildOpenCodeUrl(path, ''));
    if (query) url.search = query;
    const headers = new Headers({ accept: 'application/json', ...getOpenCodeAuthHeaders() });
    if (body !== undefined) headers.set('content-type', 'application/json');
    const response = await fetch(url, {
      method, headers, ...(body !== undefined && { body: JSON.stringify(body) }),
      ...(method !== 'POST' && { signal: AbortSignal.timeout(15000) }),
    });
    const answer: JsonValue = await response.json().catch(() => null);
    return { status: response.status, body: answer };
  };
  return {
    openCode,
    async prepareImportDurability() {
      assertManaged();
      const launch = getManagedLaunch();
      const file = launch && await managedMoveDatabase(launch).catch(() => null);
      if (!file || getManagedLaunch() !== launch) {
        throw unsaved('The destination could not locate its managed OpenCode database. Check its OpenCode installation and database settings before moving again.');
      }
      return (id, operation, digest) => {
        const failure = () => unsaved('The destination could not save the imported session durably');
        if (getManagedLaunch() !== launch) throw failure();
        try { checkpointMoveImport(file, id, operation, digest); } catch { throw failure(); }
      };
    },
    async assertIdle(id) {
      if (await hasPendingSharedPage(id)) {
        throw new IntakeError('session_waiting_shared_page', 'This session is waiting for an answer to a shared page. Move it after the answer arrives.');
      }
      const [active, jobs, answer, metadata] = await Promise.all([
        activity.fetchActiveSessionStatuses(), activity.fetchRunningBackgroundJobs(id),
        openCode('GET', `/api/session/${encodeURIComponent(id)}/inbox`), readMetadata(id), queue.load(),
      ]);
      const waiting = inbox.safeParse(answer.body).data?.data;
      const { items, sendingId } = queue.sessionSnapshot(id);
      if (!active || !jobs || !waiting || answer.status !== 200) throw busy('The session must be idle before it can move');
      const working = Object.hasOwn(active, id) || [jobs, waiting, items].some(list => list.length) || sendingId !== null || hasPendingRequests(id);
      if (working || goal.safeParse(metadata).data?.openchamber.goal.status === 'active') {
        throw busy('Finish the session’s current turn, queue or goal before moving it');
      }
    },
  };
};
