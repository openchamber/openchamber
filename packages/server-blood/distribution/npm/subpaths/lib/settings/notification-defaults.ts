import { isDeepStrictEqual } from 'node:util';
import { EMPTY_NOTIFICATION_TEMPLATES } from '@openchamber/ui/src/stores/utils/notificationTemplates.ts';
import { isRecord } from '../shared/object-guards.js';
import { binding } from '../../native.js';

export { EMPTY_NOTIFICATION_TEMPLATES };
export const DEFAULT_NOTIFICATION_SWITCHES = binding<() => Record<string, boolean>>('other.notificationSwitches')();

const templates = new Map<string, unknown>(Object.entries(EMPTY_NOTIFICATION_TEMPLATES));

export function hasOnlyDefaultNotificationTemplates(input: unknown) {
  return isRecord(input) && Object.entries(input).every(([key, value]) =>
    templates.has(key) && isDeepStrictEqual(templates.get(key), value));
}
