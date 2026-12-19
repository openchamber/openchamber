import { registerPlugin } from '@capacitor/core';

import { getClientPlatform } from '@/lib/platform';

interface DictationHoldPlugin {
    hold(): Promise<void>;
    release(): Promise<void>;
}

const native = registerPlugin<DictationHoldPlugin>('DictationHold');
const holders = new Set<symbol>();

const warn = (error: Error) => console.warn('[Dictation] Locked-screen recording is unavailable:', error.message);

export const holdDictation = (): (() => void) => {
    if (getClientPlatform() !== 'android') return () => {};
    const holder = Symbol('dictation');
    holders.add(holder);
    if (holders.size === 1) void native.hold().catch(warn);
    return () => {
        if (holders.delete(holder) && holders.size === 0) void native.release().catch(warn);
    };
};
