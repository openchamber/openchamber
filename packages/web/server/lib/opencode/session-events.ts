import { isNumber, isString } from '../shared/object-guards.js';
import type { JsonValue } from '../shared/json-values.js';

export interface EventFields {
  type?: JsonValue | undefined;
  id?: JsonValue | undefined;
  properties?: JsonValue | undefined;
  status?: JsonValue | undefined;
  info?: JsonValue | undefined;
  sessionID?: JsonValue | undefined;
  turnStartedAt?: JsonValue | undefined;
  attempt?: JsonValue | undefined;
  message?: JsonValue | undefined;
  next?: JsonValue | undefined;
  form?: JsonValue | undefined;
  requestID?: JsonValue | undefined;
  formID?: JsonValue | undefined;
  role?: JsonValue | undefined;
  tokens?: JsonValue | undefined;
  total?: JsonValue | undefined;
  cache?: JsonValue | undefined;
  input?: JsonValue | undefined;
  output?: JsonValue | undefined;
  read?: JsonValue | undefined;
  reasoning?: JsonValue | undefined;
  write?: JsonValue | undefined;
}

export const isEventObject = (value: unknown): value is EventFields => Boolean(value && typeof value === 'object');
const hasEventFields = (value: unknown): value is EventFields => value != null;
export const eventFields = <Value>(value: Value) => hasEventFields(value) ? value : undefined;
export const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
export const readRequestId = <Value>(value: Value) => (isString(value) && value.trim() ? value.trim() : '');

export const extractSessionStatusUpdate = (input: JsonValue | undefined) => {
  const payload = eventFields(input);
  if (!payload || payload.type !== 'session.status') return null;

  const properties = isEventObject(payload.properties) ? payload.properties : {};
  const status = isEventObject(properties.status) ? properties.status : {};
  const info = isEventObject(properties.info) ? properties.info : {};
  const sessionId = readRequestId(properties.sessionID);
  const type = isString(status.type) ? status.type.trim() : readRequestId(info.type);
  if (!sessionId || !type) return null;

  return {
    sessionId,
    type,
    turnStartedAt: isFiniteNumber(properties.turnStartedAt) ? properties.turnStartedAt : null,
    eventId: isString(payload.id) ? payload.id : '',
    attempt: isNumber(status.attempt) ? status.attempt : (isNumber(info.attempt) ? info.attempt : undefined),
    message: isString(status.message) ? status.message : (isString(info.message) ? info.message : undefined),
    next: isNumber(status.next) ? status.next : (isNumber(info.next) ? info.next : undefined),
  };
};
