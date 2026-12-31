import type { WalkthroughSource, ReadContext } from './contracts.js';
import type { DiffSection } from './digest.js';
import type { WalkthroughRouteService } from './routes.js';
export interface SourceRequest {
    source?: unknown;
}
interface SourceDependencies {
    getPullRequestDiff?: WalkthroughRouteService['getPullRequestDiff'] | undefined;
    readContext?: ReadContext | undefined;
}
export declare class WalkthroughSourceError extends Error {
    statusCode: number;
    code?: string;
    constructor(message: string, statusCode?: number, code?: string | undefined);
}
export declare function parseSource(raw: SourceRequest['source']): WalkthroughSource;
export declare function sourceKey(source: WalkthroughSource): string;
export declare function loadSourceSections(directory: string, source: WalkthroughSource, { getPullRequestDiff, readContext }?: SourceDependencies): Promise<{
    sections: DiffSection[];
}>;
export {};
