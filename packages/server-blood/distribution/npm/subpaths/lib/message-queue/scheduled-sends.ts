import type * as API from '../../../contracts/lib/message-queue/scheduled-sends.js';
import { binding } from '../../native.js';
import { isAutoModel } from '../routing/defaults.js';

type Sends = ReturnType<typeof API.createScheduledSends>;
type WithSet<T extends keyof Sends> = (set: Set<string>, ...args: Parameters<Sends[T]>) => ReturnType<Sends[T]>;
const assert = binding<WithSet<'assertNotCancelled'>>('mqSchedule.assertSend');
const cancel = binding<WithSet<'cancelIfSending'>>('mqSchedule.cancelSending');
const final = binding<WithSet<'isFinal'>>('mqSchedule.isFinal');

export const createScheduledSends: typeof API.createScheduledSends = (beforeSend, routesAuto) => {
  const pending = new Set<string>();
  const check: Sends['check'] = async (id, directory, item, agent) => {
    await beforeSend?.(id, directory, { scheduledTask: item.scheduledTask, sendConfig: { agent: agent ?? undefined } });
    assert(pending, item);
  };
  return {
    assertNotCancelled: item => assert(pending, item),
    check,
    checkBeforeRouting: (id, path, item) => check(id, path, item, routesAuto && isAutoModel(item.sendConfig) ? null : item.sendConfig.agent),
    cancelIfSending: (item, sending) => cancel(pending, item, sending),
    isFinal: (item, error) => final(pending, item, error),
    finish: item => { pending.delete(item.id); },
  };
};
