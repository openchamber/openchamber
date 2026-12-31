import { z } from 'zod';
import { waitArgsSchema } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import { ALARM, createAlarmCheck, prepareAlarm } from './alarm.js';
import { scriptHistoryOf } from './script-history.js';
import { SCRIPT, checkScriptAutomation, createScriptAutomation, failureStatusOf, listScriptAutomations, openCodeRefusal,
  parseScriptArgs, readOpenCodeVersion, removeScriptAutomation, scriptsUnsupported, supportsScripts, type ScriptCheck } from './script-wait.js';
import { parseJson, type Wait } from './wait-file.js';
import type * as API from '../../../contracts/lib/extension-waits/builtin-waits.js';
export type { PreparedWait } from '../../../contracts/lib/extension-waits/builtin-waits.js';

export const TIMER_SOURCE = 'timer';
export const BUILT_IN_EXTENSION = 'OpenChamber';
export const TIMER: typeof API.TIMER = {
  source: TIMER_SOURCE, extension: BUILT_IN_EXTENSION, title: 'Timer',
  description: 'Wakes the session once the given number of minutes has passed',
  params: {
    minutes: { type: 'number', description: 'Whole minutes, 1 to 1440', required: true },
    note: { type: 'string', description: 'What to do when it fires, repeated in the wake' },
  },
};
export const isBuiltIn: typeof API.isBuiltIn = row => row.guestId === null;
export const isTimer: typeof API.isTimer = row => isBuiltIn(row) && row.type === TIMER_SOURCE;
export const isScript: typeof API.isScript = row => isBuiltIn(row) && row.type === SCRIPT.source;
type Options = Parameters<typeof API.createBuiltInWaits>[0];
type Runtime = ReturnType<typeof API.createBuiltInWaits>;
type Input = Parameters<Runtime['prepare']>[1];
const markTimers = binding<Runtime['markTimers']>('waits.mark');
const prepareRecord = binding<(input: Input, args: Wait['args'] | null, id: string | null, alarm: ReturnType<typeof prepareAlarm> | null,
  now: Options['now'], createId: Options['createId']) => API.PreparedWait>('waits.prepare');
const update = binding<(wait: Wait, result: ScriptCheck | null, deps: Options, history: typeof scriptHistoryOf,
  automation: string | undefined) => void>('waits.scriptResult');
const state = z.object({ automationID: z.string().min(1) });
const automationOf = (wait: Wait) => state.safeParse(wait.state).data?.automationID;
const minutes = z.number().int().min(1).max(1440);
const failure = <T>(error: T) => error instanceof Error ? error.message : String(error);
const invalid = (message: string, status = 400) => Object.assign(new Error(message), { status });
function readArgs(raw: Input['rawArgs']) {
  if (!isString(raw)) return raw;
  const parsed = z.json().safeParse(parseJson(raw));
  return parsed.success ? parsed.data : raw;
}
export const createBuiltInWaits: typeof API.createBuiltInWaits = options => {
  const { alarmSources, request, owner, storedWaits, isSessionArchived, dropWait, timers, now, createId, isCurrent, endWait, warn } = options;
  let version: { value: string; at: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let collecting = false;
  async function currentVersion() {
    if (version && now() - version.at < 60000) return version.value;
    const value = await readOpenCodeVersion(request).catch(() => null);
    version = value === null ? null : { value, at: now() };
    return value;
  }
  function collectLater() {
    if (timer) return;
    timer = timers.setTimeout(() => {
      timer = null;
      void collectOrphans();
    }, 300000);
    timer.unref?.();
  }
  async function collectOrphans() {
    if (collecting) return;
    collecting = true;
    try {
      const current = await currentVersion();
      if (!supportsScripts(current)) {
        if (current === null) collectLater();
        return;
      }
      const live = new Set(storedWaits().filter(isScript).map(automationOf));
      let young = false;
      for (const { id, time } of await listScriptAutomations(request, owner)) {
        if (live.has(id)) continue;
        if (now() - time.created < 300000) young = true;
        else await removeScriptAutomation(request, id);
      }
      if (young) collectLater();
    } catch (error) {
      collectLater();
      warn(`[extension-waits] script automations without a wait could not be cleared: ${failure(error)}`);
    } finally { collecting = false; }
  }
  async function discard(id: string) {
    try { await removeScriptAutomation(request, id); }
    catch (error) { collectLater(); throw error; }
  }
  async function script(input: Input) {
    const parsed = parseScriptArgs(readArgs(input.rawArgs));
    if (!parsed.ok) throw invalid(parsed.error);
    const current = await currentVersion();
    if (current === null || !supportsScripts(current)) throw invalid(scriptsUnsupported(current));
    let id;
    try { id = await createScriptAutomation(request, { sessionID: input.sessionID, args: parsed.args, owner, version: current }); }
    catch (error) { throw invalid(`OpenCode refused the script: ${openCodeRefusal(error)}`, failureStatusOf(error) === 403 ? 403 : 400); }
    const result = prepareRecord(input, parsed.args, id, null, now, createId);
    result.discard = () => discard(id);
    return result;
  }
  async function checkScript(row: Wait) {
    const id = automationOf(row);
    let result: ScriptCheck | null = null;
    try {
      if (!id) throw new Error('the wait does not name its automation');
      result = await checkScriptAutomation(request, id);
    } catch (error) { warn(`[extension-waits] a script wait could not be checked: ${failure(error)}`); }
    update(row, result, options, scriptHistoryOf, id);
  }
  return {
    async sources() {
      const list: Array<typeof TIMER | typeof SCRIPT | typeof ALARM> = alarmSources ? [ALARM, TIMER] : [TIMER];
      if (supportsScripts(await currentVersion())) list.push(SCRIPT);
      return list.map(item => ({ ...item, params: { ...item.params } }));
    },
    prepare(name, input) {
      if (name === SCRIPT.source) return () => script(input);
      if (name === ALARM.source && alarmSources) return async () =>
        prepareRecord(input, null, null, prepareAlarm(readArgs(input.rawArgs), now(), input.sessionID, alarmSources), now, createId);
      if (name !== TIMER_SOURCE) return;
      return async () => {
        const parsed = waitArgsSchema(TIMER.params).safeParse(readArgs(input.rawArgs) ?? {});
        if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? "args do not match the wait's params");
        if (!minutes.safeParse(parsed.data.minutes).success) throw invalid('minutes must be a whole number from 1 to 1440');
        return prepareRecord(input, parsed.data, null, null, now, createId);
      };
    },
    markTimers, collectOrphans,
    async checkPending(due) {
      const alarm = alarmSources && createAlarmCheck(alarmSources, now);
      await Promise.all(due.filter(isBuiltIn).map(async row => {
        const archived = await Promise.resolve(isSessionArchived(row.sessionID)).catch(() => false);
        if (!isCurrent(row)) return;
        if (archived) return dropWait(row).catch(() => undefined);
        if (isScript(row)) return checkScript(row);
        if (row.type === ALARM.source && alarm) {
          if (await alarm(row) === 'silent' && isCurrent(row)) await dropWait(row);
          return;
        }
        endWait(row, 'This server cannot check the saved condition');
      }));
    },
    release(rows) {
      for (const id of rows.filter(isScript).map(automationOf)) {
        if (id) void discard(id).catch(error =>
          warn(`[extension-waits] the script automation ${id} could not be deleted yet: ${failure(error)}`));
      }
    },
    onConnected() {
      for (const row of storedWaits()) {
        if (isScript(row) && !row.wake && row.failingSince !== null) row.nextCheckAt = Math.min(row.nextCheckAt, now());
      }
      void collectOrphans();
    },
    stop() {
      if (timer) timers.clearTimeout(timer);
      timer = null;
    },
  };
};
