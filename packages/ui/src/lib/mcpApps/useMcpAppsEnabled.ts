import React from 'react';
import { readExperimentalFlags } from '@/lib/opencode/mcp-app-calls';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { subscribeToSyncConfigChanges } from '@/sync/sync-refs';

type Entry = { enabled: boolean | null; reading: boolean };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let stopConfigWatch: (() => void) | null = null;

const keyOf = (directory: string) => JSON.stringify([getRuntimeKey(), directory]);

const emit = () => {
    for (const listener of listeners) listener();
};

const read = (directory: string) => {
    const key = keyOf(directory);
    const entry = entries.get(key) ?? { enabled: null, reading: false };
    entries.set(key, entry);
    if (entry.reading) return;
    entry.reading = true;
    const isCurrent = captureRuntimeInstance();
    readExperimentalFlags(directory).then(
        (flags) => {
            if (isCurrent()) entry.enabled = flags.mcp_apps === true;
        },
        (error: Error) => console.warn('[mcp-apps] could not read OpenCode flags', error),
    ).finally(() => {
        entry.reading = false;
        emit();
    });
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    stopConfigWatch ??= subscribeToSyncConfigChanges((directory) => {
        if (entries.has(keyOf(directory))) read(directory);
    });
    return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stopConfigWatch?.();
        stopConfigWatch = null;
        entries.clear();
    };
};

export function useMcpAppsEnabled(directory: string | null): boolean {
    const enabled = React.useSyncExternalStore(
        subscribe,
        () => (directory ? entries.get(keyOf(directory))?.enabled === true : false),
    );
    React.useEffect(() => {
        if (directory && entries.get(keyOf(directory))?.enabled == null) read(directory);
    }, [directory]);
    return enabled;
}
