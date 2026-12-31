import type { StartSessionResult } from '@openchamber/sdk';
import type { guestMessageSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import type { NodesHost } from './host.js';
type SessionPayload = Extract<z.infer<typeof guestMessageSchema>, {
    type: 'start-session';
}>['payload'];
export declare function startMachineGuestSession(host: NodesHost, target: {
    nodeId: string;
    guestId: string;
    storageId: string;
    directory: string;
}, request: SessionPayload): Promise<StartSessionResult>;
export {};
