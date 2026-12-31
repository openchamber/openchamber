import type { WaitContribution } from '@openchamber/sdk';
import type { GuestRecord } from '../guests/contracts.js';
import type { Wait } from './wait-file.js';
export type WaitProvider = GuestRecord & {
    waits: WaitContribution[];
};
export declare const groupExtensionChecks: (due: Wait[], providers: Map<string, WaitProvider>, sourceOf: (wait: Wait) => string, defer: (wait: Wait, guest: WaitProvider) => boolean) => {
    groups: Map<string, {
        guest: WaitProvider;
        type: WaitContribution;
        waits: Wait[];
    }>;
    unavailable: Wait[];
    dropped: Wait[];
};
