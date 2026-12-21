import type { Unlocked, CeremonyContext } from './ceremonies.ts';
import { unlock } from './ceremonies.ts';
import { KeysApiError, type AccountDevice, type KeysServerStatus, type PendingEnrolmentWire } from './keys-api.ts';
import { KeysActionError } from './action-error.ts';

const MAX_ATTEMPTS = 3;

type AdmittingEntry = { ctx: CeremonyContext; server: KeysServerStatus | null; unlocked: Unlocked | null; accountDevices: AccountDevice[] };

export const admitWithRetry = async <Refusal,>(
  entry: AdmittingEntry, rotateIfWaiting: () => Promise<void>, enrolmentId: string,
  admitOne: (enrolment: PendingEnrolmentWire, unlocked: Unlocked, kind: string | undefined) => Promise<{ ok: true; unlocked: Unlocked } | ({ ok: false } & Refusal)>,
) => {
  for (let attempt = 0; ; attempt++) {
    entry.server = await entry.ctx.api.status();
    entry.unlocked = !entry.unlocked || entry.unlocked.head.digest !== entry.server.head?.digest ? await unlock(entry.ctx) : entry.unlocked;
    await rotateIfWaiting();
    const unlocked = entry.unlocked;
    const enrolment = entry.server.pendingEnrolments.find((pending) => pending.id === enrolmentId);
    if (!enrolment) throw new KeysActionError('enrolment-ended', 410, 'That request is no longer waiting');
    entry.accountDevices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
    try {
      const result = await admitOne(enrolment, unlocked, entry.accountDevices.find((device) => device.id === enrolment.deviceId)?.kind);
      if (!result.ok) return result;
      entry.unlocked = result.unlocked;
      entry.server = await entry.ctx.api.status();
      return result;
    } catch (error) {
      if (!(error instanceof KeysApiError && error.code === 'head_changed') || attempt >= MAX_ATTEMPTS - 1) throw error;
    }
  }
};
