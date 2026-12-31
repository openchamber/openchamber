import { type createPushTags } from './push-tags.js';
import type { createPushFanout } from './push-fanout.js';
import type { JsonValue } from '../shared/json-values.js';
export interface PluginNotice {
    title: string;
    body?: string | undefined;
    tag?: string | undefined;
    pushTag?: string | undefined;
    webUrl?: string | undefined;
    sessionId?: string | undefined;
}
export declare const resolvePluginPushTag: (tag?: string, namespace?: string) => string;
interface PluginPushDependencies {
    pushTags: ReturnType<typeof createPushTags>;
    fanoutPush: ReturnType<typeof createPushFanout>;
    readSettings: () => Promise<{
        notificationMode?: JsonValue | undefined;
        suppressMobilePushWhileDesktopActive?: JsonValue | undefined;
    }>;
    isWindowFocused: () => boolean;
    readSessionSummary: (sessionId: string) => Promise<{
        found: boolean;
        name: string;
    }>;
    phoneBodyOf: (title: string, body: string) => string;
    buildSessionDeepLinkUrl: (sessionId: string | undefined) => string;
}
export declare const createPluginPush: ({ pushTags, fanoutPush, readSettings, isWindowFocused, readSessionSummary, phoneBodyOf, buildSessionDeepLinkUrl, }: PluginPushDependencies) => ({ title, body, tag, pushTag: precomputedTag, webUrl, sessionId: requestedSessionId }: PluginNotice) => Promise<void>;
export {};
