import type { DiffCommentOrigin } from '@/lib/diffCommentOrigin';

export const WORKING_ORIGIN: DiffCommentOrigin = { kind: 'working-tree' };
export const STAGED_ORIGIN: DiffCommentOrigin = { kind: 'working-tree', staged: true };
