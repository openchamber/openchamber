import type { GuestRecord } from '../guests/contracts.js';
import type { ExtensionTrackerOptions } from './extension-tracker.js';
import type { createTrackerRegistry } from './registry.js';
export type ExtensionTrackersOptions = Pick<ExtensionTrackerOptions, 'currentGuest' | 'accounts' | 'handles' | 'oauth' | 'persistPath' | 'now' | 'warn'> & {
    listGuests: () => Promise<GuestRecord[]>;
    registry: ReturnType<typeof createTrackerRegistry>;
    sessionStatus: {
        forget: (id: string) => void;
    };
    proxyServiceRequest?: ExtensionTrackerOptions['proxy'];
    emitChanged: () => void;
};
export declare function createExtensionTrackers({ listGuests, currentGuest, registry, accounts, handles, oauth, sessionStatus, proxyServiceRequest, persistPath, emitChanged, now, warn, }: ExtensionTrackersOptions): Readonly<{
    reconcile: () => Promise<void>;
    deactivated: ({ guestId, removed }: {
        guestId: string;
        removed?: boolean;
    }) => Promise<void>;
}>;
