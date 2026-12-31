import { z } from 'zod';
import { binding } from '../../native.js';
import type { IdleStopOptions } from '../../../contracts/lib/spaces/idle-stop.js';
import { readSpaceSettingFile } from './space-setting-file.js';

export const DEFAULT_IDLE_STOP = Object.freeze({ enabled: true, hours: 4 });
export const idleStopSchema = z.object({ enabled: z.boolean(), hours: z.number().int().min(1).max(168) }).strict();
export const readIdleStopSetting = (value: unknown) => idleStopSchema.safeParse(value).data ?? { ...DEFAULT_IDLE_STOP };

const latest = binding<(active: number, now: number,
  pending: ReturnType<NonNullable<IdleStopOptions['readPendingRequests']>>,
  states: ReturnType<IdleStopOptions['readSessionStates']>) => number>('spaces.activity');
const idle = binding<(now: number, active: number, hours: number) => boolean>('spaces.idle');

export function createIdleStop({
  settingsPath, readSessionStates, readPendingRequests = () => ({}), now = Date.now, stopSpace, logger = console,
}: IdleStopOptions) {
  let active = now();
  let stopping = false;
  async function check() {
    if (stopping) return false;
    active = latest(active, now(), readPendingRequests(), readSessionStates());
    const config = await readSpaceSettingFile(settingsPath, idleStopSchema);
    if (!config?.enabled || !idle(now(), active, config.hours)) return false;
    stopping = true;
    logger.log?.(`[spaces] no session worked for ${config.hours} hours; the space stops itself`);
    await stopSpace();
    return true;
  }
  return { check };
}
export function startIdleStop(options: IdleStopOptions) {
  const { check } = createIdleStop(options);
  const timer = setInterval(() => {
    void check().catch(error => options.logger?.warn?.(`[spaces] the idle check failed: ${error?.message ?? error}`));
  }, 60_000);
  timer.unref?.();
  return () => clearInterval(timer);
}
