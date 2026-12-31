import type { ContextScope, PullContext } from './resources.js';
export declare function createContextCache(): Readonly<{
    begin: () => number;
    read: (key: string, includeCheckDetails: boolean) => PullContext | null;
    store: (key: string, scope: ContextScope, data: PullContext, includeCheckDetails: boolean, started: number) => void;
    invalidate: (scope: Partial<ContextScope>) => void;
}>;
