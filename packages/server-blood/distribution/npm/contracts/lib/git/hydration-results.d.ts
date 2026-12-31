import { parseSubmoduleManifest } from './submodule-discovery.js';
import type { CheckoutHydrationFailure, HydrationFailure } from './network-execution-contracts.js';
import type { HydrationInspection, HydrationTransfer } from './network-plan-contracts.js';
export declare function parseHydrationSubmodules(input: Parameters<typeof parseSubmoduleManifest>[0], prefix?: string): Readonly<import("./submodule-discovery.js").SubmoduleManifest>;
export declare function resolveHydrationSubmodule(module: {
    path: string;
    url: string;
}, parentEndpoint: string, prefix?: string): Readonly<{
    kind: "https" | "ssh";
    endpoint: string;
    host: string;
    port: string | null;
    path: string;
} & {
    relationship: Readonly<{
        sameHost: boolean;
        samePort: boolean;
        path: "ancestor" | "descendant" | "same" | "sibling" | "unrelated";
    }>;
}>;
export declare function hydrationError(cause: unknown): HydrationFailure;
export declare function withHydrationCleanup(work: () => Promise<void>, cleanup: () => Promise<void>): Promise<void>;
export declare function hydrationFailure(cause: unknown): CheckoutHydrationFailure;
export declare function inspectForHydrationPlan<Input, Inspection extends {
    headSha: string;
}>(inspect: (input: Input) => Promise<Inspection>, input: Input, expectedHeadSha: string): Promise<{
    inspection: Inspection | {
        headSha: string;
        requirements: [];
        transfers: [];
        sourceRequired: false;
    };
    preparedHydrationFailure?: CheckoutHydrationFailure;
}>;
export declare function withDerivedFromRemote<Target extends object>(target: Target, derivedFromRemote: string | undefined): Target & {
    derivedFromRemote?: string;
};
export declare function checkoutAuxiliaryOf(inspection: HydrationInspection, kind: HydrationTransfer['kind'], path: string): import("./network-plan-contracts.js").HydrationRequirement | null;
