import type { CursorCredential } from '../credentials/contracts.js';
import type { UsageWindow } from '../utils/contracts.js';
export declare const providerId = "cursor";
export declare const providerName = "Cursor";
export declare const importCursorCredential: () => Promise<import("../credentials/contracts.js").ManagedCredentialStatus>;
export declare const validateCursorCredential: (credential: CursorCredential) => Promise<void>;
export declare const isConfigured: () => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"cursor", "Cursor" | `Cursor ${string}`, {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
