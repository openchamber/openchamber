import { OpencodeApiError } from '@/lib/opencode/client';

export const mcpAppErrorDetail = (error: Error): string => (error instanceof OpencodeApiError ? error.detail : error.message);

export const withMcpAppErrorDetail = (error: Error): never => {
    throw new Error(mcpAppErrorDetail(error));
};
