import type { OpenCodeLifecycleState } from './lifecycle.js';
export declare const readManagedLaunch: (state: OpenCodeLifecycleState) => import("./launch-contract.js").ManagedOpenCodeLaunch | null;
export declare const sharesLocalFilesystem: (state: OpenCodeLifecycleState, connectedViaSharedService: boolean, skipStart: boolean | undefined) => boolean;
export declare const readManagedPreflight: (state: OpenCodeLifecycleState, current: () => Promise<boolean> | null) => Promise<boolean>;
