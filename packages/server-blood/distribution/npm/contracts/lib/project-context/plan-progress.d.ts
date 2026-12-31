import { type PlanFiles } from './plan-file.js';
export interface PlanProgress {
    done: number;
    total: number;
}
interface PlanSummary {
    title: string;
    progress: PlanProgress | null;
    mtimeMs: number;
}
interface PlanSummaryCacheDependencies {
    fsPromises: PlanFiles;
    parseTitle: (raw: string) => string;
}
export declare const parsePlanProgress: (raw: string) => PlanProgress | null;
export declare const createPlanSummaryCache: ({ fsPromises, parseTitle }: PlanSummaryCacheDependencies) => {
    summaryOf: (filePath: string) => Promise<PlanSummary | null>;
};
export {};
