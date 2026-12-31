import type { Application, QueryValue } from '../shared/http-contracts.js';
import { type InstalledGuest } from './catalog.js';
import type { GuestNotificationEmitter } from '../notifications/guest-notify.js';
import type { JsonValue } from './contracts.js';
import type { GuestDeactivation } from './routes.js';
type AvailabilityRoutesOptions = {
    persistPath: string;
    loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
    activated: (guestId: string) => Promise<void>;
    deactivated: (event: GuestDeactivation) => Promise<void>;
    announce: () => void;
    guestNotifier?: Pick<GuestNotificationEmitter, 'send'> | null;
};
export declare const readInstallFolders: (value: JsonValue | undefined) => string[] | null | undefined;
export declare const readUploadFolders: (value: QueryValue | undefined) => string[] | null | undefined;
export declare const registerGuestAvailabilityRoutes: (app: Application, { persistPath, loadGuest, activated, deactivated, announce, guestNotifier }: AvailabilityRoutesOptions) => void;
export {};
