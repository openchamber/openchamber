import type { OpenCodeLoad, OpenCodeLoadOptions, ProcessEntry, ProcessSummary } from './contracts.js';
export declare function parseProcessTable(text: string): Map<number, ProcessEntry>;
export declare function summarizeOpenCodeTree(table: ReadonlyMap<number, ProcessEntry>, rootPid: number, ownerPid?: number): ProcessSummary | null;
export declare function readOpenCodeLoad({ buildOpenCodeUrl, getOpenCodeAuthHeaders, platform, listProcesses, fetchImpl }: OpenCodeLoadOptions): Promise<OpenCodeLoad>;
