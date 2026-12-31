import { toPublicNotifications, toPublicQuota, toPublicTracker, toPublicService, toPublicSessionEvents, toPublicSourceControl, toPublicIntegration, toPublicWaits } from '@openchamber/sdk';
import { toPublicInlineWidgets, toPublicLinks } from './links.js';
import type { GuestCapability, OpenCodePluginOptionField } from '@openchamber/sdk';
import type { GuestPackage, GuestRecord } from './contracts.js';
export { resolveGuestServedFile } from './package-assets.js';
export declare const registerBuiltInGuests: ({ persistPath, root }: {
    persistPath: string;
    root?: string | undefined;
}) => Promise<() => void>;
export declare const isGuestPanelId: (value: unknown) => value is string;
export declare const resolveGuestPackageRoot: (rawPath: string | null | undefined) => Promise<string | null>;
type InspectionOptions = {
    openchamberVersion?: string | undefined;
    skipEngineCheck?: boolean;
};
type InspectionResult = {
    ok: true;
    guest: GuestPackage;
} | {
    ok: false;
    code: string;
    reason?: string;
    required?: string;
};
export declare const inspectGuestPackage: (packageRoot: string, { openchamberVersion, skipEngineCheck }?: InspectionOptions) => Promise<InspectionResult>;
export declare const hasGuestFrame: (guest: GuestPackage) => boolean;
export declare const setGuestConfigurationNote: (guestId: string, message: string | null) => boolean;
export type PublicGuest = Omit<GuestRecord, 'source' | 'packageRoot' | 'service' | 'sourceControl' | 'sessionEvents' | 'waits' | 'notifications' | 'tracker' | 'quota' | 'integration' | 'links' | 'inlineWidgets' | 'skills' | 'opencodePlugin' | 'capabilities' | 'sessionControl' | 'mentions' | 'providerAccounts'> & {
    source: string | undefined;
    path: string | null;
    enabled: boolean;
    notifyEnabled?: boolean;
    service?: NonNullable<ReturnType<typeof toPublicService>>;
    sourceControl?: ReturnType<typeof toPublicSourceControl>;
    sessionEvents?: ReturnType<typeof toPublicSessionEvents>;
    waits?: ReturnType<typeof toPublicWaits>;
    notifications?: ReturnType<typeof toPublicNotifications>;
    tracker?: ReturnType<typeof toPublicTracker>;
    quota?: ReturnType<typeof toPublicQuota>;
    integration?: ReturnType<typeof toPublicIntegration>;
    links?: ReturnType<typeof toPublicLinks>;
    inlineWidgets?: ReturnType<typeof toPublicInlineWidgets>;
    capabilities?: {
        requested: GuestCapability[];
        granted: GuestCapability[];
    };
    skills?: true;
    opencodePlugin?: true;
    opencodePluginOptions?: OpenCodePluginOptionField[];
    sessionControl?: {
        content: boolean;
    };
    mentions?: {
        label: string;
    };
    toolLinkSettings?: Record<string, string>;
    origin?: {
        url: string;
        ref?: string;
    };
    needsConfiguration?: string;
};
export declare const toPublicGuest: (guest: GuestRecord, toolLinkSettings?: Record<string, string> | null) => PublicGuest;
export declare const invalidateGuestCatalog: (persistPath?: string) => void;
export declare const lastLoadedGuestAt: (packageRoot: string) => GuestPackage | null;
export declare const isGuestPackageUnloaded: (packageRoot: string) => boolean;
export declare const noteGuestPackageChanged: (persistPath: string, id: string) => void;
export type InstalledGuest = GuestRecord & {
    source: string;
    capabilityGrants: GuestCapability[];
};
export declare const onGuestCheckoutRecovered: (persistPath: string, listener: (guestId: string) => void) => void;
export declare const listInstalledGuests: ({ persistPath, underCheckoutLock }: {
    persistPath: string;
    underCheckoutLock?: boolean;
}) => Promise<InstalledGuest[]>;
export declare const findInstalledGuest: (id: string, persistPath: string) => Promise<InstalledGuest | null>;
export declare const hasAvailableGuestIcon: (persistPath: string, guestId: string, packId: string, iconId: string) => Promise<boolean>;
