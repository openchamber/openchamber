import { binding } from '../../native.js';
import { reportForSessionList, sessionReportMetadataSchema } from '../dispatch-results/report.js';
import { isOperatorChildSession, sessionParentId } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError } from './error.js';
import { isLead, listedSession } from './listed-session.js';
import { createSessionReport } from './session-report.js';
import type { ControlInput } from './contracts.js';
import type { ListedSession, ListedSessionRecord } from './listed-session.js';
import type * as API from '../../../contracts/lib/openchamber-control/session-listing.js';

type Dependencies = Parameters<typeof API.createSessionListing>[0];
type Statuses = Awaited<ReturnType<Dependencies['activeSessions']>>;
type Failure = typeof OpenChamberControlError;
interface Plan {
  readonly inWork: boolean; readonly busy: boolean; readonly peers: boolean; readonly mine: boolean;
  readonly children: boolean; readonly wide: boolean; readonly everywhere: boolean; readonly withStatus: boolean;
  readonly all: boolean; readonly running: number;
  owner?: string | null;
}
interface Facts { child: boolean; parent: string | null; lead: boolean }
const positive = binding<<F extends number | null>(error: Failure, value: ControlInput['limit'], fallback: F, field: string) => number | F>('control.positive');
const planOf = binding<(error: Failure, input: ControlInput, caller: string | null) => Plan>('control.listPlan');
const pick = binding<(plan: Plan, record: ListedSessionRecord, facts: Facts, statuses: Statuses | null) => boolean>('control.listPick');
const pageEnd = binding<(error: Failure, plan: Plan, rows: ListedSession[], limit: number) => string | null | undefined>('control.listPage');
const own = binding<{ (error: Failure, action: string, input: ControlInput, owner: string | null): string;
  (error: Failure, action: string, input: ControlInput, owner: string | null, parent: string | null): string }>('control.ownSession');
export const positiveInteger: typeof API.positiveInteger = (value, fallback, field) => positive(OpenChamberControlError, value, fallback, field);

export const createSessionListing: typeof API.createSessionListing = ({
  assertSingleScope, resolveReadDirectory, readSessionWorkSettings, getClient, activeSessions, asPublicStatus, withArchiveEntry,
  isHiddenSession, workMembership, assertSessionExists, sessionService, updateSessionMetadata, boundWaits,
}) => {
  const existing = async (id: string) => assertSessionExists(await getClient(), id);
  const { report } = createSessionReport({
    updateSessionMetadata, readSession: existing, readWork: boundWaits?.readWork,
    async readLastIdleId(sessionID) {
      const page = await (await getClient()).message.list({ sessionID, limit: 100, order: 'desc' });
      return (Array.isArray(page?.data) ? page.data : []).find(row => row?.type === 'idle')?.id ?? null;
    },
  });
  async function list(input: ControlInput, contextDirectory: ControlInput['directory'], contextSession: string | undefined) {
    assertSingleScope(input);
    const caller = asNonEmptyString(contextSession);
    const plan = planOf(OpenChamberControlError, input, caller);
    plan.owner = plan.peers && caller ? sessionParentId(await existing(caller)) : caller;
    if (plan.peers && !plan.owner) {
      throw new OpenChamberControlError('peers needs a session another agent on this machine runs; this one has no such owner', 400);
    }
    const directory = plan.everywhere ? null : await resolveReadDirectory(input, contextDirectory);
    const limit = positiveInteger(input.limit, 10, 'limit');
    const { enabled, pinnedInWork, doneHint } = await readSessionWorkSettings();
    if (plan.inWork && !enabled) throw new OpenChamberControlError('In work is turned off in Settings', 409);
    const client = await getClient(directory ?? '');
    const statuses = plan.withStatus ? await activeSessions(client).catch(() => null) : null;
    if (plan.busy && !statuses) throw new OpenChamberControlError('Could not read which sessions are running', 503);
    const work = enabled ? { membership: workMembership, pinnedInWork, doneHint } : null;
    const busyTotal = Object.keys(statuses ?? {}).length;
    const rows: ListedSession[] = [];
    function collect(record: ListedSessionRecord) {
      const id = asNonEmptyString(record?.id);
      if (isHiddenSession(id, record)) return;
      const facts = { child: isOperatorChildSession(record), parent: sessionParentId(record), lead: isLead(record) };
      if (!pick(plan, record, facts, statuses)) return;
      const session = listedSession(record, work);
      if (plan.inWork && !session.inWork) return;
      const stored = plan.mine ? sessionReportMetadataSchema.safeParse(record.metadata).data : undefined;
      if (stored) session.report = reportForSessionList(stored, id ? boundWaits?.boundWait(id) ?? null : null);
      rows.push(session);
    }
    const visited = new Set<string>();
    const query = {
      ...(directory && { directory }), ...(!plan.children && { parentID: null }), ...(plan.wide && { limit: 200 }),
    };
    let after: string | undefined;
    while (rows.length <= limit && !(plan.busy && plan.running >= busyTotal)) {
      const response = await client.session.list(after ? { ...query, cursor: after } : query);
      const records = await Promise.all((Array.isArray(response?.data) ? response.data : []).map(withArchiveEntry));
      for (const record of records) {
        collect(record);
        if (rows.length > limit) break;
      }
      const next = asNonEmptyString(response?.cursor?.next);
      if (!next || !records.length || visited.has(next)) break;
      visited.add(next);
      after = next;
    }
    const cursor = pageEnd(OpenChamberControlError, plan, rows, limit);
    const sessions = plan.withStatus ? await Promise.all(rows.map(async session => ({
      ...session, status: statuses ? await asPublicStatus(statuses, session.id) : { type: 'unknown' as const },
    }))) : rows;
    return { sessions, limit, cursor, directory, archived: plan.all ? 'included' : 'excluded' };
  }
  async function manage(action: string, input: ControlInput, contextSession: string | undefined) {
    const owner = asNonEmptyString(contextSession);
    const sessionID = own(OpenChamberControlError, action, input, owner);
    const session = await existing(sessionID);
    own(OpenChamberControlError, action, input, owner, isOperatorChildSession(session) ? sessionParentId(session) : null);
    if (action === 'session.stop') {
      const client = await getClient(session.location?.directory);
      return { sessionId: sessionID, stopped: (await client.session.interrupt({ sessionID })).interrupted === true };
    }
    const { failedIds } = await sessionService.archive({ ids: [sessionID] });
    if (failedIds.length) throw new OpenChamberControlError(`Could not archive ${sessionID}`, 502);
    return { sessionId: sessionID, archived: true };
  }
  return {
    execute(action, input, contextDirectory, contextSession) {
      if (action === 'session.list') return list(input, contextDirectory, contextSession);
      if (action === 'session.archive' || action === 'session.stop') return manage(action, input, contextSession);
      return report(input, asNonEmptyString(contextSession));
    },
  };
};
