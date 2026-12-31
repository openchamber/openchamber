import { binding } from '../../native.js';
import type { AccountPushTargets, createAccountPush as Push } from '../../../contracts/lib/openchamber-account/push.js';

type Cache = { token: string; version: string; targets: AccountPushTargets };
const lookup = binding<(owner: ReturnType<Parameters<typeof Push>[0]>, cached?: Cache) => AccountPushTargets | null | undefined>('core.pushTargets');

export const createAccountPush: typeof Push = current => {
  let cached: Cache | undefined;
  return {
    async targets() {
      const owner = current();
      const previous = lookup(owner, cached);
      if (previous !== undefined) return previous;
      if (!owner?.instanceId) return null;
      const result = await owner.client.pushDevices(owner.token);
      if (result.status !== 'ok') return null;
      const targets = { instanceId: owner.instanceId, devices: result.devices };
      cached = { token: owner.token, version: result.version, targets };
      return targets;
    },
    async send(notifications) {
      const owner = current();
      if (!owner || !notifications.length) return null;
      const answer = await owner.client.pushSend(owner.token, notifications);
      return answer.status === 'ok' ? answer.results : null;
    },
    async clear(request) {
      const owner = current();
      if (!owner || !request.deviceIds.length) return null;
      const answer = await owner.client.pushClear(owner.token, request);
      return answer.status === 'ok' ? answer.results : null;
    },
  };
};
