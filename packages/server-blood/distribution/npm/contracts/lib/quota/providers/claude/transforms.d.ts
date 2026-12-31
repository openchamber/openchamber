import { z } from 'zod';
import type { ProviderUsage, UsageWindow } from '../../utils/contracts.js';
export interface ClaudeUsage {
    windows: Record<string, UsageWindow>;
    models: Record<string, ProviderUsage>;
}
export declare const toClaudeUsage: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => ClaudeUsage;
