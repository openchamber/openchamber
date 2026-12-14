import type { SourceControlReadContext } from "@/lib/source-control/types";
import type { WalkthroughBlockedReason, WalkthroughResult, WalkthroughSource } from "@/lib/walkthrough/types";

export const WALKTHROUGH_VIEW_ID = "walkthrough-view";
export const WALKTHROUGH_ROOT = "/walkthrough-repositories";
export const WALKTHROUGH_API = `${WALKTHROUGH_ROOT}/api`;
export const WALKTHROUGH_WEB = `${WALKTHROUGH_ROOT}/web`;
export const WALKTHROUGH_CONTEXT: SourceControlReadContext = {
  provider: "github", instance: "github.com", accountId: "github.com#7", repositoryId: "repo-1", bindingRevision: 4, directory: WALKTHROUGH_ROOT, primaryRemote: "origin",
};
export const WALKTHROUGH_PR = { kind: "pr", number: 17, sourceRepo: { owner: "team", repo: "project" } } as const;
export const WALKTHROUGH_ALL = { kind: "working-tree", scope: "all" } as const;

export type WalkthroughFixtureState = {
  name: string;
  missingRepo?: boolean;
  discovering?: boolean;
  unreadable?: boolean;
  activeNested?: boolean;
  rendered?: boolean;
  width?: number;
  rtl?: boolean;
  source?: "pr" | "commit" | "branch";
  prUnavailable?: boolean;
  pending?: boolean;
  error?: boolean;
  blocked?: Exclude<WalkthroughBlockedReason, "no-provider-login">;
  stages?: boolean;
  find?: boolean;
};

export const walkthroughViewStates: readonly WalkthroughFixtureState[] = [
  { name: "repositories", activeNested: true },
  { name: "empty" },
  { name: "outside-repository", missingRepo: true },
  { name: "discovering", missingRepo: true, discovering: true },
  { name: "unreadable", unreadable: true },
  { name: "pr-unavailable", source: "pr", prUnavailable: true },
  { name: "pr-pick", source: "pr" },
  { name: "pr-wait", source: "pr", pending: true },
  { name: "pr-error", source: "pr", error: true },
  { name: "commit-empty", source: "commit" },
  { name: "commit-loading", source: "commit", pending: true },
  { name: "commit-error", source: "commit", error: true },
  { name: "branch-needs-base", source: "branch" },
  { name: "branch-loading", source: "branch", pending: true },
  { name: "loading", pending: true },
  { name: "error", error: true },
  { name: "blocked", blocked: "context-too-small" },
  { name: "stages", stages: true },
  { name: "wide", rendered: true },
  { name: "narrow", rendered: true, width: 390 },
  { name: "narrow-rtl", rendered: true, width: 390, rtl: true },
  { name: "find", rendered: true, find: true },
];

export const walkthroughResult = (source: WalkthroughSource = WALKTHROUGH_ALL): WalkthroughResult => ({
  source,
  language: "en",
  generatedAt: "2026-11-15T12:00:00Z",
  model: { providerID: "fixture", modelID: "reader" },
  walkthrough: {
    title: "Repository walkthrough",
    focus: "Read how the status page handles archived folders.",
    chapters: [{
      id: "inputs", title: "Archive state", blurb: "Which folders appear in the status page", icon: "path",
      stops: [
        { id: "filter", title: "Filter archived folders", hunkIds: ["h1"], importance: "normal", prose: "Archived folders stay out of the status page." },
        { id: "label", title: "Name the archived state", hunkIds: ["h2"], importance: "normal", prose: "The archived state keeps its full label." },
      ],
    }],
  },
  hunks: [
    { id: "h1", path: "src/status.ts", oldPath: null, scope: "working", status: "modified", header: "@@ -1,1 +1,1 @@", newStart: 1, added: 1, deleted: 1, patch: "@@ -1,1 +1,1 @@\n-const name = 'all';\n+const name = 'active';\n" },
    { id: "h2", path: "src/label.ts", oldPath: null, scope: "working", status: "modified", header: "@@ -1,1 +1,1 @@", newStart: 1, added: 1, deleted: 1, patch: "@@ -1,1 +1,1 @@\n-const label = 'saved';\n+const label = 'archived';\n" },
  ],
  hunkCount: 2,
});
