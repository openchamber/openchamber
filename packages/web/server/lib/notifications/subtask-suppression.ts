import { isString } from './inputs.js';

interface SubtaskNotificationSettings {
  notifyOnSubtasks?: unknown;
}

interface SubtaskNotificationEvent {
  type?: unknown;
  properties?: {
    info?: {
      parentID?: unknown;
    } | null;
  } | null;
}

export const getParentIdFromPayload = (payload: SubtaskNotificationEvent | null | undefined) => {
  if (!payload) return undefined;
  if (payload.type !== 'session.created' && payload.type !== 'session.updated') return undefined;

  const parentID = payload.properties?.info?.parentID;
  if (isString(parentID) && parentID.length > 0) return parentID;
  return payload.type === 'session.created' ? null : undefined;
};

export const isSubtaskNotificationSuppressed = async (
  settings: SubtaskNotificationSettings,
  payload: SubtaskNotificationEvent | null | undefined,
  resolveParentId: () => Promise<string | null | undefined>,
) => {
  if (settings.notifyOnSubtasks !== false) return false;

  const parentIDFromPayload = getParentIdFromPayload(payload);
  const parentID = parentIDFromPayload
    ? parentIDFromPayload
    : await resolveParentId();

  return parentID !== null;
};
