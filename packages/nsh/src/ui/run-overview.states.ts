import type { MultiRunMember, MultiRunSummary } from "@/lib/multirun/runs";
import type { Session } from "@/lib/opencode/model";

export const RUN_KEY = '["id","5b0e8c1e-0000-4000-8000-000000000001"]';
export const MISSING_RUN_KEY = '["id","5b0e8c1e-0000-4000-8000-00000000dead"]';
export const RUN_FRAME = { width: 960, height: 720 };

const member = (sessionId: string, modelID: string, role: "run" | "fusion" = "run"): MultiRunMember => ({
  sessionId,
  identity: {
    key: RUN_KEY,
    group: { kind: "id", id: "5b0e8c1e-0000-4000-8000-000000000001" },
    groupSlug: "cache-lock",
    runGroup: "g1",
    providerID: "anthropic",
    modelID,
    role,
  },
});

const session = (id: string, idle: boolean): Session => ({
  id,
  projectID: "project",
  directory: `/repo/.worktrees/${id}`,
  title: "Lock the cache",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: idle ? { created: 1, updated: 2, idle: 2 } : { created: 1, updated: 2 },
});

export const RUN_SESSIONS: Session[] = [session("lane-a", true), session("lane-b", true), session("lane-c", false)];

export const RUN: MultiRunSummary = {
  key: RUN_KEY,
  title: "Lock the cache before the read",
  groupSlug: "cache-lock",
  lanes: [member("lane-a", "claude-sonnet"), member("lane-b", "gpt-5"), member("lane-c", "gemini-pro")],
  fusions: [],
  memberIds: ["lane-a", "lane-b", "lane-c"],
  providerIDs: ["anthropic"],
  variants: ["g1"],
  createdAt: 1,
  lastActivity: 2,
};

export const RUN_PROMPT = "Take the lock before reading the cache and make two concurrent writers fail the second save instead of overwriting the first one.";
