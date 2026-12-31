import { useSyncExternalStore } from 'react';
import { machineActivity } from '@/hooks/useMachineList';
import { chooseAutoTarget, listMachines, MachineRequestError, type AutoChoice, type MachineActivity } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { everyDelay } from '@/lib/timing/everyDelay';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

export const machinesDisabled = (error: Error) => error instanceof MachineRequestError &&
    (error.code === 'enterprise_mode' || error.code === 'machines_disabled');

function report<T>(read: (signal: AbortSignal) => Promise<T>, current: () => boolean, refuse: () => void) {
    const listeners = new Set<() => void>();
    let value: T | null | undefined;
    let pending: AbortController | undefined;
    let stop: (() => void) | undefined;
    const publish = (result: T | null | undefined) => {
        value = result;
        for (const notify of listeners) notify();
    };
    const refresh = async () => {
        if (document.hidden || pending || !current()) return;
        const request = new AbortController();
        pending = request;
        const result = await read(request.signal).catch((error) => {
            if (!request.signal.aborted && current() && machinesDisabled(error)) refuse();
            return null;
        });
        if (pending !== request) return;
        pending = undefined;
        if (current()) publish(result);
    };
    const stopReading = () => {
        stop?.();
        stop = undefined;
        document.removeEventListener('visibilitychange', refresh);
        pending?.abort();
        pending = undefined;
    };
    const subscribe = (notify: () => void) => {
        listeners.add(notify);
        if (listeners.size === 1 && current()) {
            void refresh();
            stop = everyDelay(5_000, refresh);
            document.addEventListener('visibilitychange', refresh);
        }
        return () => {
            listeners.delete(notify);
            if (!listeners.size) stopReading();
        };
    };
    const replace = (result: T) => {
        pending?.abort();
        pending = undefined;
        publish(result);
    };
    const pause = () => {
        stopReading();
        publish(null);
    };
    return { subscribe, snapshot: () => value, active: () => listeners.size > 0, replace, pause, clear: () => publish(undefined) };
}

function createReports() {
    const current = captureRuntimeInstance();
    let refused = false;
    const allowed = () => {
        const policy = useEnterprisePolicyStore.getState();
        return current() && !refused && !(policy.status === 'known' && !policy.remoteMachines);
    };
    const previews = new Map<string, ReturnType<typeof report<AutoChoice>>>();
    const refuse = () => {
        if (!allowed()) return;
        refused = true;
        list.pause();
        for (const entry of previews.values()) entry.pause();
        void useEnterprisePolicyStore.getState().load();
    };
    const list = report(async signal => {
        const { nodes, localActivity } = await listMachines(signal, true);
        const readings = new Map<string, MachineActivity>(nodes.filter(node => node.reach === 'online').map(node => [node.id, machineActivity(node)]));
        readings.set('local', localActivity);
        if (!signal.aborted && allowed()) for (const entry of previews.values()) {
            const target = entry.snapshot()?.target;
            if (target?.kind === 'node' && !readings.has(target.nodeId)) entry.clear();
        }
        return readings;
    }, allowed, refuse);
    const subscribe = (notify: () => void) => {
        if (!list.active()) refused = false;
        return list.subscribe(notify);
    };
    const preview = (directory: string, model: string | null) => {
        const key = JSON.stringify([directory, model]);
        const existing = previews.get(key);
        if (existing) return existing;
        for (const [id, entry] of previews) {
            if (previews.size < 16) break;
            if (!entry.active()) previews.delete(id);
        }
        const entry = report(signal => chooseAutoTarget(directory, model, signal), allowed, refuse);
        previews.set(key, entry);
        return entry;
    };
    return { current, allowed, refuse, list: { ...list, subscribe }, preview };
}

let reports: ReturnType<typeof createReports> | undefined;
function runtimeReports() {
    if (!reports?.current()) reports = createReports();
    return reports;
}

const empty = () => undefined;
const inactive = () => empty;

export function useDraftMachineReports(enabled: boolean, directory: string | null, model: string | null) {
    const runtime = useSyncExternalStore(subscribeRuntimeEndpointChanged, runtimeReports, runtimeReports);
    const blocked = useEnterprisePolicyStore(state => state.status === 'known' && !state.remoteMachines);
    const list = enabled && !blocked ? runtime.list : null;
    const preview = list && directory ? runtime.preview(directory, model) : null;
    const readings = useSyncExternalStore(list?.subscribe ?? inactive, list?.snapshot ?? empty, empty);
    const cached = useSyncExternalStore(preview?.subscribe ?? inactive, preview?.snapshot ?? empty, empty);
    const accepts = (value: AutoChoice) => value.target?.kind !== 'node' || Boolean(list?.snapshot()?.has(value.target.nodeId));
    const choice = !cached || accepts(cached) ? cached : undefined;
    return {
        current: () => runtime.allowed() && Boolean(preview?.active()),
        choice: blocked ? null : choice, accepts, refuse: runtime.refuse, replace: preview?.replace, loading: Boolean(list) && readings === undefined,
        activityFor: (id: string) => readings?.get(id),
    };
}
