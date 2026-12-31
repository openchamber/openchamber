import { notificationsProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import type { GuestNotification, NotificationsContribution, ServiceContribution } from '@openchamber/sdk';
import type { z } from 'zod';
import type { GuestRecord } from '../guests/contracts.js';
import type { proxyGuestServiceRequest } from '../guests/service.js';
import type { createOutboundHandles } from '../source-control/outbound-handles.js';
import type { createNotificationChannelAccounts } from './channel-accounts.js';
export type NotificationChannelGuest = GuestRecord & {
    notifications: NotificationsContribution;
    service: ServiceContribution;
};
export type ChannelProbeData = z.infer<typeof schemas.data['auth.probe']>;
export type ChannelAccountData = z.infer<typeof schemas.data['auth.verify']>;
export type ChannelNotifyData = z.infer<typeof schemas.data.notify>;
type OutgoingChannelNotification = Omit<GuestNotification, 'kind'> & {
    kind: GuestNotification['kind'] | 'share-answer';
};
export interface ExtensionNotificationDelivery {
    notification: OutgoingChannelNotification;
    requireHidden: boolean;
}
export interface ExtensionNotificationChannelDependencies {
    listGuests: () => Promise<GuestRecord[]>;
    proxyServiceRequest: typeof proxyGuestServiceRequest;
    persistPath: string;
    accounts: ReturnType<typeof createNotificationChannelAccounts>;
    handles: ReturnType<typeof createOutboundHandles>;
    isAnyUiVisible?: () => boolean;
    now?: () => number;
    createId?: () => string;
    warn?: (...args: unknown[]) => void;
}
declare const isChannelString: (value: unknown) => value is string;
export declare const isNotificationChannelGuest: (guest: GuestRecord | null | undefined) => guest is NotificationChannelGuest;
export declare const normalizeChannelInstance: (value: Parameters<typeof isChannelString>[0]) => string | null;
export declare const createExtensionNotificationChannels: ({ listGuests, proxyServiceRequest, persistPath, accounts, handles, isAnyUiVisible, now, createId, warn, }: ExtensionNotificationChannelDependencies) => Readonly<{
    reconcile: () => Promise<void>;
    deactivated: ({ guestId, removed }: {
        guestId: string;
        removed?: boolean;
    }) => Promise<void>;
    connect: ({ providerId, instance, token, username }: {
        providerId: string;
        instance?: unknown;
        token?: unknown;
        username?: unknown;
    }) => Promise<import("./channel-accounts.js").PublicNotificationChannel>;
    disconnect: ({ providerId }: {
        providerId: string;
    }) => Promise<{
        removed: boolean;
    }>;
    list: () => Promise<{
        providerId: string;
        guestId: string;
        name: string;
        channel: any;
        account: import("./channel-accounts.js").PublicNotificationChannel | null;
    }[]>;
    deliver: ({ notification, requireHidden }: ExtensionNotificationDelivery) => Promise<void>;
}>;
export {};
