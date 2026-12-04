import { z } from 'zod';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';
import type {
  QuickPushAPI,
  QuickPushCommitInput,
  QuickPushCommitPlan,
  QuickPushCommitPlanInput,
  QuickPushCommitResult,
  QuickPushConflictFileDetail,
  QuickPushConflictResolutionSide,
  QuickPushConflictState,
  QuickPushPreflightResult,
  QuickPushPublishInput,
  QuickPushPublishOutcome,
  QuickPushPushTarget,
  QuickPushPushTargetInput,
  QuickPushSyncInput,
  QuickPushSyncResult,
} from '@openchamber/ui/lib/api/quick-push';

const API_BASE = '/api/git/quick-push';

const errorBodySchema = z.object({ error: z.string().optional(), code: z.string().optional() });

class QuickPushRequestError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'QuickPushRequestError';
    this.code = code;
  }
}

const errorFrom = async (response: Response, fallback: string) => {
  const parsed = errorBodySchema.safeParse(await response.json().catch(() => null));
  if (parsed.success) {
    return new QuickPushRequestError(
      parsed.data.code ?? 'QUICK_PUSH_FAILED',
      parsed.data.error ?? fallback,
    );
  }
  return new QuickPushRequestError('QUICK_PUSH_FAILED', fallback);
};

const postJson = async <Result>(path: string, body: string): Promise<Result> => {
  const response = await runtimeFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!response.ok) {
    throw await errorFrom(response, `Quick push request failed (${response.status})`);
  }
  return await response.json() as Result;
};

const getJson = async <Result>(path: string, query: { directory: string; path?: string }): Promise<Result> => {
  const response = await runtimeFetch(path, { query });
  if (!response.ok) {
    throw await errorFrom(response, `Quick push request failed (${response.status})`);
  }
  return await response.json() as Result;
};

export const createWebQuickPushAPI = (): QuickPushAPI => ({
  preflight: (directory) => postJson<QuickPushPreflightResult>(
    `${API_BASE}/preflight`,
    JSON.stringify({ directory }),
  ),
  planCommit: (input: QuickPushCommitPlanInput) => postJson<QuickPushCommitPlan>(
    `${API_BASE}/commit-plan`,
    JSON.stringify(input),
  ),
  planPushTarget: (input: QuickPushPushTargetInput) => postJson<QuickPushPushTarget>(
    `${API_BASE}/push-target`,
    JSON.stringify(input),
  ),
  commit: (input: QuickPushCommitInput) => postJson<QuickPushCommitResult>(
    `${API_BASE}/commit`,
    JSON.stringify(input),
  ),
  sync: (input: QuickPushSyncInput) => postJson<QuickPushSyncResult>(
    `${API_BASE}/sync`,
    JSON.stringify(input),
  ),
  publish: (input: QuickPushPublishInput) => postJson<QuickPushPublishOutcome>(
    `${API_BASE}/publish`,
    JSON.stringify(input),
  ),
  getConflictState: (directory: string) => getJson<QuickPushConflictState>(
    `${API_BASE}/conflicts`,
    { directory },
  ),
  getConflictFile: (directory: string, path: string) => getJson<QuickPushConflictFileDetail>(
    `${API_BASE}/conflict-file`,
    { directory, path },
  ),
  resolveConflict: async (directory: string, path: string, resolution: { side: QuickPushConflictResolutionSide; content?: string }) => {
    await postJson<{ success: boolean }>(
      `${API_BASE}/conflict-resolve`,
      JSON.stringify({ directory, path, side: resolution.side, content: resolution.content }),
    );
  },
  revertConflict: async (directory: string, path: string) => {
    await postJson<{ success: boolean }>(
      `${API_BASE}/conflict-revert`,
      JSON.stringify({ directory, path }),
    );
  },
});
