import type { OpenCodeClient } from '@opencode/client';
import type { LimitFailoverAnnouncement } from './runtime.js';
type NoticeClient = {
    session: Pick<OpenCodeClient['session'], 'get' | 'synthetic'>;
};
export declare const MODEL_SWITCH_NOTICE_SOURCE = "openchamber-model-switch";
export declare const createModelSwitchOwnerNotice: (client: () => NoticeClient) => (announcement: LimitFailoverAnnouncement) => Promise<boolean>;
export {};
