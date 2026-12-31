import type { GuestCapability, OpenChamberManifest } from '@openchamber/sdk';
import type { CapabilityScope } from './persist.js';
type OptionalScope<T> = T | null | undefined;
type ScopedContributions = Pick<OpenChamberManifest['contributes'], 'filesystem' | 'origins' | 'urlSchemes' | 'integration' | 'service' | 'sourceControl' | 'sessionEvents' | 'notifications' | 'tracker' | 'quota' | 'mentions' | 'sessionControl' | 'links' | 'waits'> & {
    inlineWidgets?: import('../../../inline-widget.js').GuestInlineWidgetContribution[];
};
export declare const guestGrantScope: (guest: ScopedContributions) => {
    filesystem?: string[] | undefined;
    origins?: string[] | undefined;
    urlSchemes?: string[] | undefined;
    wake?: string[] | undefined;
    apiOrigin?: string | undefined;
    oauth?: {
        authorizeUrl: string;
        tokenUrl: string;
    } | undefined;
    service?: {
        exec: string[];
        sockets: string[];
        sourceControl?: {
            defaultInstances: string[];
            custom: boolean;
        } | undefined;
        sessionEvents?: {
            events: string[];
            content: boolean;
        } | undefined;
        keepRunning?: true | undefined;
        schedule?: string[] | undefined;
        mentions?: true | undefined;
        sessionControl?: {
            content: boolean;
        } | undefined;
        notifications?: {
            kind: "fixed";
            origin: string;
        } | {
            kind: "user";
        } | undefined;
        tracker?: {
            instances: {
                kind: "fixed";
                origin: string;
            } | {
                kind: "user";
            };
            oauth: {
                authorizeUrl: string;
                tokenUrl: string;
            } | null;
            urls: string[];
        } | undefined;
        quota?: {
            providers: string[];
        } | undefined;
    } | undefined;
    links?: {
        action: string;
        keys: string[];
        origin: string | null;
        identifier: string | null;
        urls: string[];
    } | undefined;
    inlineWidgets?: {
        name: string;
        args: string[];
        origin: string | null;
        identifier: string | null;
        urls: string[];
        content: boolean;
    }[] | undefined;
};
export declare const sameCredentialTarget: (stored: OptionalScope<CapabilityScope>, current: CapabilityScope) => boolean;
export declare const effectiveGrants: (granted: GuestCapability[], stored: CapabilityScope | undefined, current: CapabilityScope) => GuestCapability[];
export {};
