import { binding } from '../../native.js';
import { withStoredSessionMode } from '../permission-auto-accept/runtime.js';
import { isRecord } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/opencode/stored-session-state.js';
export type * from '../../../contracts/lib/opencode/stored-session-state.js';

type State = API.StoredSessionState;
const nonempty = binding<(stored: State | null) => State | null>('core.storedState');
const project = binding<<Session>(session: Session, stored: State, apply: typeof withStoredSessionMode) =>
  Session>('core.storedSession');
export const withoutRetiredMetadataKeys = binding<typeof API.withoutRetiredMetadataKeys>('core.stripMetadata');
export const withStoredSessionState: typeof API.withStoredSessionState = (session, stored) =>
  project(session, stored, withStoredSessionMode);
export const readStoredSessionState: typeof API.readStoredSessionState = async read => {
  if (!read) return null;
  try { return nonempty(await read()); }
  catch (error) {
    console.warn('[proxy] session metadata unavailable:', (isRecord(error) ? error.message : undefined) ?? error);
    return null;
  }
};
