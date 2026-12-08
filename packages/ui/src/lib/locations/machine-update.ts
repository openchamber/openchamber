import { create } from 'zustand';
import { z } from 'zod';

import type { UpdateInfo } from '@/lib/desktop';
import { runtimeFetch, type RuntimeFetchOptions } from '@/lib/runtime-fetch';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { installWebUpdate, reportedUnreachable, waitForUpdateApplied } from '@/lib/web-update';
import { parseUpdateCheckResponse } from '@/stores/useUpdateStore';
import { retryMachine, type Machine } from './nodes-api';

export const MACHINE_UPDATE_CAPABILITY = 'node.update.v1';

const CHECK_MAX_AGE_MS = 30 * 60_000;
const FAILED_CHECK_RETRY_MS = 5 * 60_000;

export type MachineUpdateBlock = 'on-machine' | 'opencode-version' | 'enterprise';

export type MachineUpdateCheck =
  | { kind: 'available'; current: string; latest: string }
  | { kind: 'blocked'; block: MachineUpdateBlock; current: string; latest: string | null; requiredOpenCode: string | null }
  | { kind: 'current'; current: string }
  | { kind: 'failed' };

export type MachineUpdateRun =
  | { phase: 'installing' | 'restarting' | 'queued' }
  | { phase: 'failed'; reason: 'request' | 'install' | 'unchanged' | 'timeout'; error: string | null; version: string | null };

export type MachineUpdateOutcome =
  | { kind: 'updated'; version: string | null; machine: Machine | null }
  | { kind: 'queued' }
  | { kind: 'cancelled' }
  | { kind: 'failed'; run: Extract<MachineUpdateRun, { phase: 'failed' }>; machine: Machine | null };

type State = {
  runtime: string;
  checks: Readonly<Record<string, { result: MachineUpdateCheck; at: number }>>;
  runs: Readonly<Record<string, MachineUpdateRun>>;
};

export const useMachineUpdateStore = create<State>(() => ({ runtime: getRuntimeKey(), checks: {}, runs: {} }));

export type MachineUpdateConfirm = { name: string; busy: number; start: () => void };
export const useMachineUpdateConfirm = create<{ pending: MachineUpdateConfirm | null }>(() => ({ pending: null }));

const runtimeChange = { controller: new AbortController() };

subscribeRuntimeEndpointChanged(() => {
  runtimeChange.controller.abort();
  runtimeChange.controller = new AbortController();
  useMachineUpdateConfirm.setState({ pending: null });
  useMachineUpdateStore.setState({ runtime: getRuntimeKey(), checks: {}, runs: {} });
});

const checksInFlight = new Map<string, Promise<void>>();
const checkKey = (machineId: string) => `${getRuntimeKey()}\n${machineId}`;

export const machineUpdateSupport = (machine: Pick<Machine, 'reach' | 'last' | 'linked'>): 'remote' | 'on-machine' | null => {
  if (machine.reach === 'needs_update') return 'on-machine';
  if (!machine.linked || machine.reach !== 'online' || !machine.last) return null;
  return machine.last.capabilities.includes(MACHINE_UPDATE_CAPABILITY) ? 'remote' : 'on-machine';
};

export const machineUpdateFetch = (machineId: string): typeof runtimeFetch => (input, init: RuntimeFetchOptions = {}) => {
  const url = new URL(String(input), 'http://machine');
  const query = new URLSearchParams(url.search);
  query.set('directory', `/nodes/${machineId}`);
  const pathname = url.pathname === '/health'
    ? '/api/openchamber/node/version'
    : url.pathname.replace(/^\/api\/openchamber\/update-/, '/api/openchamber/node/update-');
  return runtimeFetch(pathname, { ...init, query });
};

const setCheck = (machineId: string, result: MachineUpdateCheck) => useMachineUpdateStore.setState((state) => ({
  checks: { ...state.checks, [machineId]: { result, at: Date.now() } },
}));

const setRun = (machineId: string, run: MachineUpdateRun | null) => useMachineUpdateStore.setState((state) => {
  const runs = { ...state.runs };
  if (run) runs[machineId] = run;
  else delete runs[machineId];
  return { runs };
});

const checkOf = (info: UpdateInfo): MachineUpdateCheck => {
  const current = info.currentVersion;
  if (!info.available || !info.version) return { kind: 'current', current };
  if (info.installBlocked === 'opencode-version') {
    return { kind: 'blocked', block: 'opencode-version', current, latest: info.version, requiredOpenCode: info.requiredOpenCodeVersion ?? null };
  }
  if (info.installBlocked) return { kind: 'blocked', block: 'on-machine', current, latest: info.version, requiredOpenCode: null };
  return { kind: 'available', current, latest: info.version };
};

const refusal = z.object({ code: z.literal('enterprise_mode') });
const checkAnswer = z.object({
  available: z.boolean().optional(),
  error: z.string().optional(),
  version: z.string().optional(),
  currentVersion: z.string().optional(),
  installBlocked: z.string().optional(),
  requiredOpenCodeVersion: z.string().optional(),
  openCodeVersion: z.string().optional(),
  packageManager: z.string().optional(),
});

const readCheck = async (machineId: string): Promise<MachineUpdateCheck> => {
  const response = await machineUpdateFetch(machineId)('/api/openchamber/update-check?appType=web&reportUsage=false', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  }).catch(() => null);
  if (!response) return { kind: 'failed' };
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 403 && refusal.safeParse(payload).success) {
    return { kind: 'blocked', block: 'enterprise', current: '', latest: null, requiredOpenCode: null };
  }
  const parsed = checkAnswer.safeParse(payload);
  return response.ok && parsed.success && !parsed.data.error ? checkOf(parseUpdateCheckResponse(parsed.data)) : { kind: 'failed' };
};

export const checkMachineUpdate = (machineId: string, { force = false } = {}): Promise<void> => {
  const known = useMachineUpdateStore.getState().checks[machineId];
  const maxAge = known?.result.kind === 'failed' ? FAILED_CHECK_RETRY_MS : CHECK_MAX_AGE_MS;
  if (!force && known && Date.now() - known.at < maxAge) return Promise.resolve();
  const key = checkKey(machineId);
  const pending = checksInFlight.get(key);
  if (pending) return pending;
  const isCurrentRuntime = captureRuntimeInstance();
  const run = readCheck(machineId)
    .then((result) => { if (isCurrentRuntime()) setCheck(machineId, result); })
    .finally(() => checksInFlight.delete(key));
  checksInFlight.set(key, run);
  return run;
};

export const startMachineUpdate = async (machineId: string): Promise<MachineUpdateOutcome> => {
  const isCurrentRuntime = captureRuntimeInstance();
  const { signal } = runtimeChange.controller;
  const machineFetch = machineUpdateFetch(machineId);
  const fetchUpdate: typeof runtimeFetch = (input, init) => (signal.aborted ? Promise.reject(signal.reason) : machineFetch(input, init));
  const known = useMachineUpdateStore.getState().checks[machineId]?.result;
  const previousVersion = known && known.kind !== 'failed' && known.current ? known.current : undefined;
  let machine: Machine | null = null;
  const fail = (run: Extract<MachineUpdateRun, { phase: 'failed' }>): MachineUpdateOutcome => {
    if (!isCurrentRuntime()) return { kind: 'cancelled' };
    setRun(machineId, run);
    return { kind: 'failed', run, machine };
  };

  setRun(machineId, { phase: 'installing' });
  const installed = await installWebUpdate(fetchUpdate);
  if (!isCurrentRuntime()) return { kind: 'cancelled' };
  if (!installed.success) return fail({ phase: 'failed', reason: 'request', error: installed.error ?? null, version: null });
  if (!installed.autoRestart) {
    setRun(machineId, { phase: 'queued' });
    return { kind: 'queued' };
  }

  setRun(machineId, { phase: 'restarting' });
  const applied = await waitForUpdateApplied(installed.target, previousVersion, { fetchUpdate, wentDownWhen: reportedUnreachable('node_unreachable'), signal });
  if (!isCurrentRuntime()) return { kind: 'cancelled' };
  if (applied.status === 'timeout') return fail({ phase: 'failed', reason: 'timeout', error: null, version: null });
  if (applied.status === 'failed') return fail({ phase: 'failed', reason: 'request', error: applied.error, version: null });

  machine = await retryMachine(machineId).then((answer) => answer.node).catch(() => null);
  await checkMachineUpdate(machineId, { force: true });
  if (!isCurrentRuntime()) return { kind: 'cancelled' };
  if (applied.status === 'install-failed') return fail({ phase: 'failed', reason: 'install', error: null, version: applied.currentVersion ?? previousVersion ?? null });
  if (applied.status === 'unchanged') return fail({ phase: 'failed', reason: 'unchanged', error: null, version: applied.currentVersion });
  setRun(machineId, null);
  const after = useMachineUpdateStore.getState().checks[machineId]?.result;
  return { kind: 'updated', version: after && after.kind !== 'failed' && after.current ? after.current : null, machine };
};
