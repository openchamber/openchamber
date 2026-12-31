import { SURFACE_FRAME_SEQ_HEADER, SURFACE_VIEWER_CONTROLS_HEADER, SURFACE_VIEWER_HEADER } from '@openchamber/sdk';
import type { GuestRecord } from './contracts.js';
import type { SurfaceGuest, SurfaceRuntimeOptions, SurfaceSession } from './surface-contracts.js';
export declare const isSurfaceGuest: (guest: GuestRecord | null | undefined) => guest is SurfaceGuest;
export declare const createGuestSurfaceRuntime: ({ server, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, persistPath, findGuest, idleStopMs, openServiceRequest, holdService, createViewerId, setTimer, clearTimer, }: SurfaceRuntimeOptions) => {
    userControls(guestId: string): boolean;
    noteAgentActivity(guestId: string): void;
    endForGuest(guestId: string): void;
    viewerHeaders(guestId: string, viewerId: string): {
        [SURFACE_VIEWER_HEADER]: string;
        [SURFACE_VIEWER_CONTROLS_HEADER]: string;
        [SURFACE_FRAME_SEQ_HEADER]: string;
    } | null;
    sessionOf(guestId: string): SurfaceSession | null;
    stop(): void;
};
