import { binding } from '../../native.js';
import type * as Paths from '../../../contracts/lib/nodes/paths.js';

export const NODES_ROOT = '/nodes';
export const SESSION_ID_ROUTE = /^\/api\/(?:session|openchamber\/sessions)\/([^/]+)(?:\/|$)/;
export const nodeKeyOf = binding<typeof Paths.nodeKeyOf>('spaces.nodeKey');
export const keyOnNode = binding<typeof Paths.keyOnNode>('spaces.keyOnNode');
export const parseNodeKey = binding<typeof Paths.parseNodeKey>('spaces.parseNodeKey');
export const isUnderNodesRoot = binding<typeof Paths.isUnderNodesRoot>('spaces.nodesRoot');
export const isSpaceKey = binding<typeof Paths.isSpaceKey>('spaces.spaceKey');
export const eventDirectoryOf = binding<typeof Paths.eventDirectoryOf>('spaces.eventDirectory');
export const refuseNodeDirectory: typeof Paths.refuseNodeDirectory = value => isUnderNodesRoot(value)
  ? 'A directory under /nodes/ belongs to another machine and is named in the query or the directory header of a request to it'
  : null;
export function createProjectIdFromKey(value: string) {
  const path = value.replaceAll('\\', '/').replace(/\/+$/, '').trim();
  return path ? `path_${Buffer.from(path).toString('base64url')}` : '';
}

const copy = (record: import('../../../contracts/lib/event-stream/contracts.js').JsonObject) => ({ ...record });
type Adapt = typeof Paths.adaptSessionRecord;
type Native = (...args: [...Parameters<Adapt>, typeof copy, typeof createProjectIdFromKey]) => ReturnType<Adapt>;
const session = binding<Native>('spaces.adaptSession');
const event = binding<Native>('spaces.adaptEvent');
export const adaptSessionRecord: Adapt = (node, value) => session(node, value, copy, createProjectIdFromKey);
export const adaptEventPayload: Adapt = (node, value) => event(node, value, copy, createProjectIdFromKey);
