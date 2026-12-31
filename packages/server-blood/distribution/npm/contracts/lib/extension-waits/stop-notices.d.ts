import { WAITS_WIRE_VERSION } from '@openchamber/sdk';
import type { JsonValue, WaitContribution } from '@openchamber/sdk';
import type { PublicWait } from './public-wait.js';
import type { StopWaitInput } from './runtime.js';
import type { Wait } from './wait-file.js';
type StopProvider = {
    waits: WaitContribution[];
};
type StopRequestBody = {
    v: typeof WAITS_WIRE_VERSION;
    requestId: string;
    wait: Pick<Wait, 'id' | 'type' | 'args' | 'state'>;
};
interface StopWaitsHost<Provider extends StopProvider> {
    waitsOf: (sessionID: string) => Wait[];
    load: () => Promise<void>;
    drop: (...waits: Wait[]) => Promise<Wait[]>;
    toPublicWait: (wait: Wait) => PublicWait;
    listProviders: () => Promise<Map<string, Provider>>;
    ask: (guest: Provider, path: string, body: StopRequestBody) => Promise<JsonValue | undefined>;
    createId: () => string;
    warn: (...args: unknown[]) => void;
    requireSession: (rawSessionID: StopWaitInput['sessionID'], action: string) => string;
}
type StopOptions = {
    notify?: boolean;
};
type StopWaits = ((rawSessionID: StopWaitInput['sessionID'], waitId?: StopWaitInput['waitId'], options?: StopOptions) => Promise<{
    waiting: PublicWait[];
    stopped: number;
}>) & {
    flush: () => Promise<void>;
};
export declare const createStopWaits: <Provider extends StopProvider>({ waitsOf, load, drop, toPublicWait, listProviders, ask, createId, warn, requireSession }: StopWaitsHost<Provider>) => StopWaits;
export {};
