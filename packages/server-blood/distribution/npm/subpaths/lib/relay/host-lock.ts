import { randomUUID } from 'node:crypto';
import { hostname as localHost } from 'node:os';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isRecord } from '../shared/guards.js';
import type { createRelayHostLock as Factory } from '../../../contracts/lib/relay/host-lock.js';

const claim = z.object({
  pid: z.coerce.number().int().positive(), instance: z.string().nullable().catch(null),
  host: z.string().nullable().catch(null), refreshedAt: z.number().catch(0),
});
const active = binding<(current: z.infer<typeof claim> | undefined, instance: string, host: string, now: () => number,
  alive: (pid: number) => boolean) => ReturnType<ReturnType<typeof Factory>['otherLiveClaimant']>>('account.hostClaim');
export const createRelayHostLock: typeof Factory = ({
  lockFilePath: file, fs, process: proc, hostname: host = localHost(), now = Date.now, logger = console,
}) => {
  const pid = proc.pid;
  const instance = randomUUID();
  function read() {
    try { return claim.safeParse(JSON.parse(fs.readFileSync(file, 'utf8'))).data; }
    catch { return undefined; }
  }
  function alive(id: number) {
    try { proc.kill(id, 0); return true; }
    catch (error) { return isRecord(error) && error.code === 'EPERM'; }
  }
  function write() {
    try { fs.writeFileSync(file, JSON.stringify({ pid, instance, host, refreshedAt: now() })); }
    catch (error) {
      const message = isRecord(error) ? error.message ?? error : error;
      logger.warn(`[Relay] could not write host claim file: ${message}`);
    }
    return true;
  }
  const otherLiveClaimant = () => active(read(), instance, host, now, alive);
  return {
    tryClaim: () => otherLiveClaimant() === null && write(),
    forceClaim: () => write(),
    otherLiveClaimant,
    release() {
      if (read()?.instance !== instance) return;
      try { fs.unlinkSync(file); } catch { return; }
    },
  };
};
