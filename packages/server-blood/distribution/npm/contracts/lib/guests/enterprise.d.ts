import { requestedGuestCapabilities } from '@openchamber/sdk';
export declare const enterpriseBlockedCapabilities: (guest: Parameters<typeof requestedGuestCapabilities>[0], { source, gitUrl }?: {
    source?: string;
    gitUrl?: string | undefined;
}, policy?: import("../enterprise-mode.js").EnterprisePolicy) => any;
