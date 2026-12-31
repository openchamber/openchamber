import { remoteAssignments, routeAssignments } from '@openchamber/web/server/lib/openchamber-control/assignment-routing.js';
import { createRemoteChildren, NOT_REMOTE } from '@openchamber/web/server/lib/openchamber-control/remote-children.js';
import { createSessionListing, positiveInteger } from '@openchamber/web/server/lib/openchamber-control/session-listing.js';
import { createWorkerGate, type SquadControl } from '@openchamber/web/server/lib/openchamber-control/squad-worker.js';

type Remote = Parameters<typeof createRemoteChildren>[0];
declare const dependencies: Parameters<typeof remoteAssignments>[0];
declare const shared: Omit<Remote, 'trackStart' | 'reserveSlot'>;
declare const listing: Parameters<typeof createSessionListing>[0];
declare const squads: SquadControl;
const readSession: Remote['readSession'] = async () => ({ metadata: {}, time: { archived: null } });
const start = async () => ({ bind(id: string) { id.trim(); }, release() {} });
const current = createRemoteChildren({ ...shared, trackStart: start });
createRemoteChildren({ ...shared, reserveSlot: start });
const outcome = await current.run('session.list', {}, undefined, async () => ({}));
const local: boolean = outcome === NOT_REMOTE;
remoteAssignments(dependencies, readSession, async () => ({ failedIds: [] }), async () => true);
const gate = createWorkerGate(squads);
const answer: object | { kept: symbol } = await routeAssignments(dependencies, gate, async () => ({ kept: Symbol('kept') }), readSession)('session.list');
const page = await createSessionListing(listing).execute('session.list', {}, null, 's');
const cursor: string | null | undefined = 'cursor' in page ? page.cursor : undefined;
const limit: number | null = positiveInteger('3', null, 'limit');
// @ts-expect-error one way to track a start is required
createRemoteChildren({ ...shared });
void [local, answer, cursor, limit];
