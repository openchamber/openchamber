import { z } from 'zod';
import type { SessionProject } from '../projects/contracts.js';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
export declare const INTAKE_ROUTE = "/api/openchamber/node";
export declare const MAX_CARRIED_FILE_BYTES: number;
export declare const MAX_CARRIED_TOTAL_BYTES: number;
export declare const moveFilesSchema: z.ZodArray<z.ZodObject<{
    path: z.ZodString;
    content: z.ZodString;
    mode: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>>;
export declare const moveDestinationSchema: z.ZodEnum<{
    existing: "existing";
    worktree: "worktree";
}>;
export type MoveDestination = z.infer<typeof moveDestinationSchema>;
export declare const moveCheckoutHolderSchema: z.ZodObject<{
    directory: z.ZodString;
    dirty: z.ZodBoolean;
    headMatchesCommit: z.ZodBoolean;
    diverged: z.ZodBoolean;
}, z.core.$strip>;
declare const moveCheckoutInspectionSchema: z.ZodObject<{
    holder: z.ZodNullable<z.ZodObject<{
        directory: z.ZodString;
        dirty: z.ZodBoolean;
        headMatchesCommit: z.ZodBoolean;
        diverged: z.ZodBoolean;
    }, z.core.$strip>>;
    branchDiverged: z.ZodBoolean;
    branchClash: z.ZodBoolean;
}, z.core.$strip>;
type MoveCheckoutInspection = z.infer<typeof moveCheckoutInspectionSchema>;
export declare const prepareSchema: z.ZodObject<{
    directory: z.ZodString;
    branch: z.ZodNullable<z.ZodString>;
    commit: z.ZodString;
    patch: z.ZodNullable<z.ZodString>;
    untracked: z.ZodArray<z.ZodObject<{
        path: z.ZodString;
        content: z.ZodString;
        mode: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    destination: z.ZodOptional<z.ZodEnum<{
        existing: "existing";
        worktree: "worktree";
    }>>;
}, z.core.$strip>;
export declare class IntakeError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, message: string, status?: number);
}
export declare const insideRoot: (root: string, relative: string) => string;
export declare const inspectMoveCheckout: (directory: string, branch: string | null, commit: string) => Promise<MoveCheckoutInspection>;
export declare const checkoutRollbackSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"worktree">;
    project: z.ZodString;
    directory: z.ZodString;
    createdBranch: z.ZodOptional<z.ZodString>;
    createdTip: z.ZodOptional<z.ZodString>;
    rewind: z.ZodOptional<z.ZodObject<{
        branch: z.ZodString;
        head: z.ZodString;
        appliedHead: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>, z.ZodObject<{
    kind: z.ZodLiteral<"checkout">;
    directory: z.ZodString;
    head: z.ZodString;
    appliedHead: z.ZodString;
    tracked: z.ZodArray<z.ZodString>;
    added: z.ZodArray<z.ZodString>;
    newDirectories: z.ZodArray<z.ZodString>;
}, z.core.$strip>], "kind">;
export type CheckoutRollback = z.infer<typeof checkoutRollbackSchema>;
export declare function restoreMoveCheckout(rollback: CheckoutRollback): Promise<void>;
export declare const prepareCheckout: (input: z.infer<typeof prepareSchema>, saveRollback?: (rollback: CheckoutRollback | undefined) => void, platform?: NodeJS.Platform) => Promise<{
    directory: string;
}>;
export declare function registerMachineIntakeRoutes(app: Application, { express, registerProject }: {
    express: ExpressFactory;
    registerProject: (resolve: (projects: SessionProject[]) => Promise<SessionProject>) => Promise<SessionProject>;
}): void;
export {};
