import { z } from 'zod';
import { isAutoModel } from '../routing/defaults.js';
import { isRecord } from '../shared/object-guards.js';
import type { ScheduledTaskProvenance } from '../scheduled-tasks/existing-session.js';
import type { QueueSendConfig } from './send-config.js';

type BeforeSend = (sessionId: string, directory: string, item: { scheduledTask: ScheduledTaskProvenance; sendConfig: { agent?: string | undefined } }) => Promise<void>;
type SendingItem = { id: string };
type ScheduledItem = SendingItem & { scheduledTask: ScheduledTaskProvenance; sendConfig: QueueSendConfig };

const isRefusal = z.unknown().transform((error) => isRecord(error) && (error.statusCode === 404 || error.statusCode === 409 || error.statusCode === 422)).parse;

export const createScheduledSends = (beforeSend: BeforeSend | undefined, routesAuto: boolean) => {
  const cancelled = new Set<string>();

  const assertNotCancelled = (item: SendingItem) => {
    if (cancelled.has(item.id)) throw Object.assign(new Error('Scheduled task was cancelled'), { statusCode: 409 });
  };

  const check = async (sessionId: string, directory: string, item: ScheduledItem, agent: string | null | undefined) => {
    await beforeSend?.(sessionId, directory, { scheduledTask: item.scheduledTask, sendConfig: { agent: agent ?? undefined } });
    assertNotCancelled(item);
  };

  return {
    assertNotCancelled,
    check,
    checkBeforeRouting: (sessionId: string, directory: string, item: ScheduledItem) =>
      check(sessionId, directory, item, routesAuto && isAutoModel(item.sendConfig) ? null : item.sendConfig.agent),
    cancelIfSending: (item: SendingItem, sendingId: string | undefined) => {
      if (item.id !== sendingId) return false;
      cancelled.add(item.id);
      return true;
    },
    isFinal: (item: SendingItem, error: Parameters<typeof isRefusal>[0]) => cancelled.has(item.id) || isRefusal(error),
    finish: (item: SendingItem) => { cancelled.delete(item.id); },
  };
};
