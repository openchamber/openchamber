export const LEAD = "ses_lead";
export const CHILD = "ses_child";
export const DIRECTORY = "/repo/app";
export const CALLS_KEY = "__lead_calls__";
export const NOW = Date.UTC(2026, 10, 3, 12, 0);

const coverage = { agents: "complete", activeAgents: "complete", activeMs: "complete", tokens: "complete", cost: "complete" };
const stats = { agents: 4, activeAgents: 2, activeMs: 5_400_000, tokens: 1_250_000, cost: 12.5, coverage };
const empty = { pools: [], evidence: [], decisions: [] };
const direction = (id: string, title: string, state: "active" | "closed", line: string) => ({
  id, title, goal: `${title} goal`, line, state, closedAt: state === "closed" ? NOW - 60_000 : null, updatedAt: NOW - 60_000,
  results: state === "closed" ? [`${title} shipped`] : [], stats: { ...stats, activeAgents: 1 },
  sessions: [{ sessionId: CHILD, title: "Parser agent", machineId: null }],
});

export const OVERVIEW = {
  ...empty,
  pools: [{ poolId: "pool_1", revision: 3, goal: "Port the **settings** pages", state: "running", total: 4, done: 1, running: 2, blocked: 1 }],
  decisions: [
    { id: "dec_2", at: NOW - 120_000, topic: "Storage", decision: "Keep SQLite", reason: "One file to back up", authority: "user" },
    { id: "dec_1", at: NOW - 240_000, topic: "Release", decision: "Ship on Friday", reason: null, authority: "lead", supersededBy: "dec_2" },
  ],
  evidence: [{ id: "ev_1", source: "session", at: NOW - 90_000, text: "Parser done", state: "done", sessionId: CHILD, title: "Parser report" }],
  sessionId: LEAD, stale: false, summary: "Two directions move, the parser is done.", summaryAt: NOW - 30_000,
  refresh: { running: false, needed: false, nextAllowedAt: null, error: null },
  strategy: { enabled: true, running: false, error: null, lastReviewAt: NOW - 3_600_000 },
  nextBefore: null, stats, directions: [direction("dir_a", "Settings", "active", "Pages are in review"), direction("dir_b", "Parser", "closed", "")],
};

export const DIRECTION = {
  ...direction("dir_a", "Settings", "active", "Pages are in review"), ...empty,
  sessions: [{ sessionId: CHILD, title: "Parser agent", machineId: null, machine: null, active: true }],
};

export const QUEUE = {
  sessionId: LEAD, poolId: "pool_1", revision: 3,
  tasks: [
    { key: "appearance", role: "build", brief: "Port the Appearance page", state: "running", waiting: [], model: "small" },
    { key: "voice", role: "build", brief: "Port the Voice page", state: "blocked", waiting: ["appearance"], question: "Which voice?" },
  ],
};

export const TASK = { sessionId: LEAD, poolId: "pool_1", revision: 3, key: "appearance", brief: "Port the Appearance page in full", dependsOn: [], resources: ["settings"], acceptance: "Looks the same" };

export const DIGEST = {
  questions: [
    { id: "q1", title: "Where do settings live?", about: "", question: "Pick a place.", options: [{ label: "Sidebar" }, { label: "Dialog" }], recommended: "Sidebar", at: NOW - 600_000 },
    { id: "q2", title: "Answered already?", about: "", question: "", options: [{ label: "Yes" }], at: NOW - 700_000 },
  ],
  tracks: [{ id: "t1", title: "Icons", line: "port the `icon` set" }, { id: "dir_a", title: "Settings", line: "shown as a direction" }],
  news: [{ text: "The parser landed", at: NOW - 100 }, { text: "Old news", at: NOW - 900_000 }],
  suggestions: ["Add a dark icon"],
  updatedAt: NOW - 100,
};
