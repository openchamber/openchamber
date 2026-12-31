import { serviceHostCallSchema } from '@openchamber/sdk/schemas';
import { type GuestPluginOptionsAccess } from './opencode-plugin-options.js';
import { z } from 'zod';
import type { GuestRecord } from './contracts.js';
import type { PluginSecretVault } from './plugin-secret-vault.js';
import type { HostCallbackRoute } from './host-callback.js';
import type { createOpenChamberControlService } from '../openchamber-control/service.js';
import type { SessionControlExecute } from '../openchamber-control/contracts.js';
import type { createGuestInstructions } from './instructions.js';
import type { createGuestMarks } from './marks.js';
import { type createProviderAccounts } from './provider-accounts.js';
import type { GuestNotificationEmitter } from '../notifications/guest-notify.js';
export type ServiceHostControl = Pick<ReturnType<typeof createOpenChamberControlService>, 'resolveSessionDirectory' | 'stopSession' | 'answerPermission' | 'answerForm' | 'dismissOpenForms'> & {
    execute: SessionControlExecute;
};
export interface ServiceHostApiOptions {
    listGuests: () => Promise<GuestRecord[]>;
    control: ServiceHostControl;
    instructions: Pick<ReturnType<typeof createGuestInstructions>, 'set'>;
    readSettings: (guest: GuestRecord) => Promise<Record<string, string>>;
    readLocale?: () => Promise<string>;
    opencodePluginOptions?: GuestPluginOptionsAccess;
    pluginSecretVault?: PluginSecretVault;
    emitToFrames: (guestId: string, topic: string, data: Extract<ServiceHostCall, {
        method: 'panels.emit';
    }>['input']['data']) => void;
    setConfigurationNote: (guestId: string, message: string | null) => void;
    marks: Pick<ReturnType<typeof createGuestMarks>, 'set'>;
    notify?: Pick<GuestNotificationEmitter, 'send'>;
    providerAccounts: Pick<ReturnType<typeof createProviderAccounts>, 'list' | 'activate'>;
    guestIdOfToken?: (token: string) => string | null;
    now?: () => number;
}
type ServiceHostCall = z.infer<typeof serviceHostCallSchema>;
type Result =
    | { sessionId: string; directory: string | null }
    | { sent: true }
    | { status: import('../openchamber-control/contracts.js').PublicSessionStatus['type'] }
    | { reply: string | null }
    | { stopped: boolean }
    | { answered: true }
    | { saved: true }
    | { delivered: true }
    | { settings: Record<string, string> }
    | { locale: string }
    | import('./opencode-plugin-options.js').GuestPluginOptionsSnapshot & { applied?: boolean }
    | import('@openchamber/sdk').GuestNotifyResult
    | { providers: import('@openchamber/sdk').ServiceProviderAccounts[] }
    | import('@openchamber/sdk').ServiceProviderAccountActivationResult;
export declare const createServiceHostApi: ({ listGuests, control, instructions, readSettings, readLocale, opencodePluginOptions, emitToFrames, setConfigurationNote, marks, notify, providerAccounts, guestIdOfToken, now }: ServiceHostApiOptions) => {
    register: () => () => void;
    serve: ({ bearer, body }: Parameters<HostCallbackRoute['serve']>[0]) => Promise<{
        status: number;
        body: {
            error: {
                message: string;
                code: string;
            };
        };
    } | {
        status: number;
        body: {
            result: Result;
        };
    }>;
    refusal: (bearer: string) => {
        status: number;
        body: {
            error: {
                message: string;
                code: string;
            };
        };
    } | null;
};
type ServiceHostUiEvent = {
    type: 'openchamber:guest-service-event';
    properties: {
        guestId: string;
        topic: string;
        data: Extract<ServiceHostCall, {
            method: 'panels.emit';
        }>['input']['data'];
    };
} | {
    type: 'openchamber:guest-plugin-options-changed';
    properties: {
        guestId: string;
    };
} | {
    type: 'openchamber:guests-changed';
    properties: Record<string, never>;
};
export declare const registerServiceHostApi: ({ dataDir, broadcast, refreshManagedConfig, supportsSecrets, ...options }: Pick<ServiceHostApiOptions, 'control' | 'instructions' | 'marks' | 'notify' | 'providerAccounts' | 'pluginSecretVault'> & {
    dataDir: string;
    broadcast: (event: ServiceHostUiEvent) => void;
    refreshManagedConfig?: () => Promise<{
        updated: boolean;
    }>;
    supportsSecrets?: () => boolean;
}) => void;
export {};
