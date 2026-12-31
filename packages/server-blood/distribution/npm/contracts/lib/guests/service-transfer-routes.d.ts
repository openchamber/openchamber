import type { Application, Request, Response } from '../shared/http-contracts.js';
import type { findInstalledGuest } from './catalog.js';
import { GuestServiceError } from './service.js';
export declare const sendServiceRequestFailure: (res: Response, error: GuestServiceError) => Response<unknown>;
export declare const withRequesterLocale: (req: Request, headers: Record<string, string> | undefined) => Record<string, string> | undefined;
export declare const registerGuestServiceTransferRoute: (app: Application, { persistPath, panelIdleStopMs, loadGuest, surfaceViewerHeaders, }: {
    persistPath: string;
    panelIdleStopMs: number;
    loadGuest: (id: string | undefined) => ReturnType<typeof findInstalledGuest>;
    surfaceViewerHeaders: (guestId: string, viewerId: string) => Record<string, string> | null;
}) => void;
