import { binding } from '../../native.js';
import type { Decision, ReconcileInput } from '../../../contracts/lib/account-sync/reconcile.js';
import type { ItemBody, MergeResult } from '../../../contracts/lib/account-sync/contracts.js';

const reconcile = binding<(input: ReconcileInput) => Decision | undefined>('account.reconcile');
const merged = binding<(result: MergeResult, item: ItemBody | null) => Decision>('account.merged');
const later = binding<(item: ItemBody | null, remote: ReconcileInput['remote'], at: number, device: string) => Decision>('account.laterSide');

export async function reconcileItem(input: ReconcileInput) {
  const { adapter, local, remote } = input;
  const decision = reconcile(input);
  if (decision) return decision;
  const item = await input.readLocal();
  if (!item || !adapter.merge || !remote) return later(item, remote, local?.t ?? 0, input.deviceId);
  const result = adapter.merge({
    key: remote.key, base: await input.readBase(),
    local: { item, t: local?.t ?? 0, device: input.deviceId },
    remote: { item: remote.item, t: remote.record.t, device: remote.record.device },
  });
  return merged(result, remote.item);
}
