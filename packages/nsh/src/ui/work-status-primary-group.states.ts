import type { GitStatus } from "@/lib/api/types";
import type { Message } from "@/lib/opencode/model";
import { prVisualStateOf } from "@/lib/source-control/prVisualState";
import type { CISummary } from "@/lib/source-control/types";
import type { SessionCostSettings } from "@/stores/useSessionCostSettingsStore";
import type { PrVisualSummary } from "@/stores/useGitHubPrStatusStore";

export const PRIMARY_GROUP_DIRECTORY = "/repo";

export const PRIMARY_GROUP_SPACE_ID = "0a1b2c3d4e5f";
export const PRIMARY_GROUP_NODE_ID = "5f4e3d2c1b0a";

export const PRIMARY_GROUP_COST_SETTINGS: SessionCostSettings = {
  sessionCostAlertsEnabled: true,
  sessionCostWarnThreshold: 1,
  sessionCostCriticalThreshold: 20,
};

export type PrimaryGroupPrSource = {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  base: string;
  head: string;
  checks: CISummary | null;
};

export type PrimaryGroupCost = { ownCost: number; subagentCosts: readonly number[] };

export type WorkStatusPrimaryGroupState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string | null;
  showSession: boolean;
  showRepository: boolean;
  messages: readonly Message[];
  gitStatus: GitStatus | null;
  directory?: string;
  mobile?: boolean;
  gitDirectory?: string;
  spaceName?: string;
  machineName?: string;
  pr?: PrimaryGroupPrSource;
  cost?: PrimaryGroupCost;
};

export const primaryGroupDirectory = (state: Pick<WorkStatusPrimaryGroupState, "id" | "directory">) =>
  state.directory ?? `${PRIMARY_GROUP_DIRECTORY}/${state.id}`;

export const primaryGroupPrSummary = (source: PrimaryGroupPrSource): PrVisualSummary => ({
  provider: "github",
  number: source.number,
  visualState: prVisualStateOf({
    state: "open",
    draft: source.draft,
    checksState: source.checks?.state,
    mergeable: undefined,
    mergeableState: undefined,
  }),
  prState: "open",
  draft: source.draft,
  title: source.title.trim().length > 0 ? source.title : null,
  url: source.url,
  base: source.base,
  head: source.head,
  checks: source.checks,
  canMerge: null,
  mergeableState: null,
  repo: { owner: "example", repo: "repo" },
});

export const primaryGroupCostRollup = (cost: PrimaryGroupCost) => {
  const subagentCost = cost.subagentCosts.reduce((sum, value) => sum + value, 0);
  return {
    totalCost: cost.ownCost + subagentCost,
    ownCost: cost.ownCost,
    subagentCost,
    subagentCount: cost.subagentCosts.length,
  };
};

const assistant = (id: string, input: number, cacheRead: number): Extract<Message, { role: "assistant" }> => ({
  id,
  sessionID: "ses_work_status",
  role: "assistant",
  time: { created: 1, completed: 2 },
  agent: "build",
  providerID: "anthropic",
  modelID: "claude",
  tokens: { input, output: 900, reasoning: 0, cache: { read: cacheRead, write: 0 } },
});

const compaction: Message = {
  id: "msg_compaction",
  sessionID: "ses_work_status",
  role: "compaction",
  time: { created: 3 },
  status: "completed",
  reason: "auto",
  summary: "",
};

const status = (fields: Partial<GitStatus>): GitStatus => ({
  current: "feature/work-status",
  tracking: "origin/feature/work-status",
  ahead: 0,
  behind: 0,
  files: [],
  isClean: true,
  ...fields,
});

const CHANGED: GitStatus = status({
  ahead: 2,
  behind: 1,
  isClean: false,
  files: [
    { path: "src/app.ts", index: " ", working_dir: "M" },
    { path: "src/lib/config.ts", index: "M", working_dir: " " },
    { path: "README.md", index: " ", working_dir: "M" },
  ],
  diffStats: {
    staged: { "src/lib/config.ts": { insertions: 12, deletions: 3 } },
    working: { "src/app.ts": { insertions: 40, deletions: 18 }, "README.md": { insertions: 2, deletions: 0 } },
  },
});

const MEASURED = [assistant("msg_1", 30_000, 60_000)];
const HIGH = [assistant("msg_1", 20_000, 150_000)];

const PR: PrimaryGroupPrSource = {
  number: 1842,
  title: "Show the work status of a session beside the chat",
  url: "https://github.com/example/repo/pull/1842",
  draft: false,
  base: "main",
  head: "feature/work-status",
  checks: { state: "pending", total: 6, success: 4, failure: 1, pending: 1 },
};

const DRAFT_PR: PrimaryGroupPrSource = {
  number: 1907,
  title: "",
  url: "https://github.com/example/repo/pull/1907",
  draft: true,
  base: "main",
  head: "feature/work-status",
  checks: null,
};

export const workStatusPrimaryGroupStates: readonly WorkStatusPrimaryGroupState[] = [
  { id: "primary-session", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: true, showRepository: false, messages: MEASURED, gitStatus: null },
  { id: "primary-session-high", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: true, showRepository: false, messages: HIGH, gitStatus: null },
  { id: "primary-compacted", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: true, showRepository: false, messages: [...MEASURED, compaction], gitStatus: null },
  { id: "primary-repository", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: false, showRepository: true, messages: [], gitStatus: CHANGED },
  { id: "primary-rebase", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: false, showRepository: true, messages: [], gitStatus: status({ attentionReason: "rebase" }) },
  { id: "primary-both", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: true, showRepository: true, messages: MEASURED, gitStatus: CHANGED },
  { id: "primary-empty", width: 320, direction: "ltr", sessionId: "ses_work_status", showSession: true, showRepository: true, messages: [], gitStatus: null },
  { id: "primary-narrow", width: 200, direction: "ltr", sessionId: "ses_work_status", showSession: true, showRepository: true, messages: MEASURED, gitStatus: CHANGED },
  { id: "primary-rtl", width: 320, direction: "rtl", sessionId: "ses_work_status", showSession: true, showRepository: true, messages: MEASURED, gitStatus: CHANGED },
  {
    id: "primary-space",
    width: 320,
    direction: "ltr",
    sessionId: "ses_work_status",
    showSession: false,
    showRepository: true,
    messages: [],
    gitStatus: null,
    directory: `/spaces/${PRIMARY_GROUP_SPACE_ID}/workspace`,
    spaceName: "review-space",
  },
  {
    id: "primary-machine",
    width: 320,
    direction: "ltr",
    sessionId: "ses_work_status",
    showSession: false,
    showRepository: true,
    messages: [],
    gitStatus: null,
    directory: `/nodes/${PRIMARY_GROUP_NODE_ID}/work/repo`,
    machineName: "",
  },
  {
    id: "primary-pr",
    width: 320,
    direction: "ltr",
    sessionId: "ses_work_status_pr",
    showSession: true,
    showRepository: true,
    messages: MEASURED,
    gitStatus: CHANGED,
    gitDirectory: `${PRIMARY_GROUP_DIRECTORY}/primary-pr/packages/app`,
    pr: PR,
    cost: { ownCost: 0.75, subagentCosts: [0.3, 0.2] },
  },
  {
    id: "primary-pr-mobile",
    width: 320,
    direction: "ltr",
    sessionId: "ses_work_status_mobile",
    showSession: true,
    showRepository: true,
    messages: MEASURED,
    gitStatus: CHANGED,
    mobile: true,
    pr: DRAFT_PR,
    cost: { ownCost: 0.4, subagentCosts: [] },
  },
];
