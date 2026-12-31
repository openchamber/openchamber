import { binding } from '../../native.js';
import { extractSessionStatusUpdate } from '../opencode/session-events.js';
import type * as API from '../../../contracts/lib/session-goal/events.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';

const event = binding<{
  (kind: 'session.status', payload: JsonObject | undefined, read: typeof extractSessionStatusUpdate): ReturnType<typeof API.extractSessionStatus>;
  (kind: 'session.idle', payload: JsonObject | undefined): ReturnType<typeof API.extractAbortedAssistant>;
  (kind: 'session.archived', payload: JsonObject | undefined): string;
  (kind: 'session.updated', payload: JsonObject | undefined): ReturnType<typeof API.extractSessionUpdate>;
  (kind: 'isArchived', payload: JsonValue | undefined): boolean;
}>('core.goalEvent');
export const extractSessionStatus: typeof API.extractSessionStatus = value => event('session.status', value, extractSessionStatusUpdate);
export const extractAbortedAssistant: typeof API.extractAbortedAssistant = value => event('session.idle', value);
export const extractArchivedSession: typeof API.extractArchivedSession = value => event('session.archived', value);
export const extractSessionUpdate: typeof API.extractSessionUpdate = value => event('session.updated', value);
export const isArchivedSession: typeof API.isArchivedSession = value => event('isArchived', value);
