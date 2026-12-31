import { randomUUID } from 'node:crypto';
import { CronExpressionParser } from 'cron-parser';
import {
  SERVICE_SCHEDULE_IDLE_MS, SERVICE_SCHEDULE_PATH, SERVICE_SCHEDULE_TIMEOUT_MS, SERVICE_SCHEDULE_WIRE_VERSION,
  type ServiceScheduleEntry,
} from '@openchamber/sdk';
import { guestFeature } from '../../guest-feature.js';
import { hasErrorCode } from './input-guards.js';
import type { GuestRecord } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/service-lifetime.js';

type Guest = GuestRecord & { service: NonNullable<GuestRecord['service']> };
type Held = { guest: Guest; release: () => void; busy: boolean; failures: number; retry: number };
type Schedule = { id: string; entry: ServiceScheduleEntry };
type Timer = { timer: NodeJS.Timeout; cron: string; timezone: string | null };
const maxDelay = 2 ** 31 - 1;
function eligible(guest?: GuestRecord): guest is Guest {
  return !!guest?.service && Array.isArray(guest.capabilityGrants) && guestFeature(guest, 'service');
}
export const createServiceLifetime: typeof API.createServiceLifetime = ({
  listGuests, proxyServiceRequest, holdService, serviceStatus, persistPath, createId = () => randomUUID(),
  warn = (...args) => console.warn(...args),
}) => {
  const held = new Map<string, Held>();
  const timers = new Map<string, Timer>();
  let interval: NodeJS.Timeout | undefined;
  let stopped = false;
  const target = (guest: Guest) => ({
    guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
    granted: guest.capabilityGrants, persistPath, responseMax: 4096,
  });
  const needsStart = (item: Held) => !item.busy && Date.now() >= item.retry && serviceStatus(item.guest.id) !== 'ready';
  async function start(item: Held) {
    item.busy = true;
    try {
      await proxyServiceRequest({ ...target(item.guest), method: 'GET', path: '/health' });
      item.failures = 0;
      item.retry = 0;
    } catch (error) {
      const code = hasErrorCode(error) ? error.code ?? 'error' : 'error';
      if (stopped || code === 'DISABLED') return;
      item.retry = Date.now() + Math.min(300000, 5000 * 2 ** item.failures);
      item.failures++;
      if (item.failures === 1) warn(`[service-lifetime] ${item.guest.id}: its service could not be started (${code}); trying again`);
    } finally { item.busy = false; }
  }
  function retain(wanted: Map<string, Guest>) {
    for (const [id, item] of held) {
      if (wanted.has(id)) continue;
      item.release();
      held.delete(id);
    }
    for (const [id, guest] of wanted) {
      const item = held.get(id);
      if (item) item.guest = guest;
      else held.set(id, { guest, release: holdService(id), busy: false, failures: 0, retry: 0 });
    }
    if (!held.size) {
      clearInterval(interval);
      interval = undefined;
    } else if (!interval) {
      interval = setInterval(() => { if ([...held.values()].some(needsStart)) void reconcile(); }, 15000);
      interval.unref?.();
    }
    for (const item of held.values()) if (needsStart(item)) void start(item);
  }
  async function dispatch({ id, entry }: Schedule, at: number) {
    let guest: GuestRecord | undefined;
    try { guest = (await listGuests()).find(item => item.id === id); }
    catch { return; }
    if (!eligible(guest)) return;
    const label = `[service-lifetime] ${id}: the scheduled run "${entry.id}"`;
    try {
      const result = await proxyServiceRequest({
        ...target(guest), method: 'POST', path: SERVICE_SCHEDULE_PATH, timeoutMs: SERVICE_SCHEDULE_TIMEOUT_MS,
        idleStopMs: guest.service.keepRunning ? undefined : SERVICE_SCHEDULE_IDLE_MS,
        body: JSON.stringify({ v: SERVICE_SCHEDULE_WIRE_VERSION, requestId: createId(), id: entry.id, at }),
      });
      if (result.status < 200 || result.status >= 300) warn(`${label} was answered with HTTP ${result.status}`);
    } catch (error) { warn(`${label} failed (${hasErrorCode(error) ? error.code ?? 'error' : 'error'})`); }
  }
  function arm(key: string, schedule: Schedule) {
    const { entry, id } = schedule;
    const { cron, timezone } = entry;
    let at: number;
    try {
      at = CronExpressionParser.parse(cron, { currentDate: new Date(Date.now()), ...(timezone && { tz: timezone }) }).next().getTime();
    } catch {
      warn(`[service-lifetime] ${id}: the schedule "${entry.id}" has a cron expression or timezone that does not parse; it never runs`);
      return;
    }
    const wait = Math.max(0, at - Date.now());
    const timer = setTimeout(() => {
      timers.delete(key);
      if (stopped) return;
      if (wait <= maxDelay) void dispatch(schedule, at);
      arm(key, schedule);
    }, Math.min(wait, maxDelay));
    timer.unref?.();
    timers.set(key, { timer, cron, timezone: timezone ?? null });
  }
  async function reconcile() {
    if (stopped) return;
    let guests: GuestRecord[];
    try { guests = await listGuests(); }
    catch { return; }
    if (stopped || !Array.isArray(guests)) return;
    const keep = new Map<string, Guest>();
    const wanted = new Map<string, Schedule>();
    for (const guest of guests) {
      if (!eligible(guest)) continue;
      if (guest.service.keepRunning) keep.set(guest.id, guest);
      for (const entry of guest.service.schedule ?? []) wanted.set(`${guest.id}:${entry.id}`, { id: guest.id, entry });
    }
    retain(keep);
    for (const [key, timer] of timers) {
      const next = wanted.get(key)?.entry;
      if (next && next.cron === timer.cron && (next.timezone ?? null) === timer.timezone) continue;
      clearTimeout(timer.timer);
      timers.delete(key);
    }
    for (const [key, schedule] of wanted) if (!timers.has(key)) arm(key, schedule);
  }
  function stop() {
    stopped = true;
    clearInterval(interval);
    interval = undefined;
    retain(new Map());
    for (const item of timers.values()) clearTimeout(item.timer);
    timers.clear();
  }
  return { reconcile, stop };
};
