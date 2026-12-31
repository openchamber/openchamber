import type { SpaceExec } from './command-contracts.js';
import type { ExecHttpResponse } from './exec-http.js';
import type { IdleStopSetting } from './idle-stop.js';
import type { permissionDefaultOf } from './space-permission-default.js';
export declare const createSpaceToken: () => string;
export interface SpaceServerRequest {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string | null;
    timeoutSeconds?: number;
}
export declare function createSpaceServerChannel({ exec, wait, now }: {
    exec: SpaceExec;
    wait?: (milliseconds: number) => Promise<void>;
    now?: () => number;
}): {
    writeToken: (spaceId: string, token: string) => Promise<string>;
    writeIdleStop: (spaceId: string, setting: IdleStopSetting) => Promise<string>;
    writePermissionDefault: (spaceId: string, setting: ReturnType<typeof permissionDefaultOf>) => Promise<string>;
    writeUserTaskTitle: (spaceId: string, setting: {
        title: string;
    }) => Promise<string>;
    readToken: (spaceId: string) => Promise<string>;
    linkPlugin: (spaceId: string) => Promise<string>;
    request: (spaceId: string, { method, path, headers, body, timeoutSeconds }: SpaceServerRequest) => Promise<ExecHttpResponse>;
    waitUntilReady: (spaceId: string) => Promise<void>;
};
