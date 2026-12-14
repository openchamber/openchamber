import type { ChangeIdPreflight } from "@/components/views/git/changeIdPreflight";
import type { ChangeRequest, Project, SourceControlReadContext } from "@/lib/source-control/types";
import type { SourceControlStatus } from "@/stores/useGitHubPrStatusStore";

export const PR_SECTION_ID = "pull-request-section";
export const PR_SETTLED_ID = `${PR_SECTION_ID}-settled`;
export const PR_REFRESH_MS = 650;
export const PR_BRANCH = "feature/checkout-summary";
export const PR_BODY = "Explain the checkout summary and the new validation.";
export const PR_TITLE = "Build a clearer checkout summary";
export const PR_BASES = ["remotes/origin/main", "remotes/origin/release", "remotes/upstream/internal", "remotes/origin/HEAD -> origin/main"];
export type PrFixture = {
  name: string;
  base?: string;
  branch?: string;
  ahead?: number;
  unpublished?: boolean;
  width?: number;
  rtl?: boolean;
  provider?: string;
  review?: boolean;
  preflight?: ChangeIdPreflight;
  historical?: "merged" | "closed";
  live?: boolean;
  revision?: number;
  uploaded?: boolean;
  binding?: "missing" | "pending" | "error";
  statusError?: boolean;
  capability?: "loading" | "available" | "unsupported" | "error";
  upstream?: boolean;
  stacked?: boolean;
  generatePending?: boolean;
  generateError?: boolean;
  createPending?: boolean;
  createError?: boolean;
  noBases?: boolean;
};

const ready: ChangeIdPreflight = { status: "ready", commits: 1, subject: "Update checkout summary", tip: "a".repeat(40), missing: "none", missingCount: 0 };
export const prStates: readonly PrFixture[] = [
  { name: "create" },
  { name: "base-branch", branch: "main" },
  { name: "base-input", base: "HEAD", noBases: true },
  { name: "binding-loading", binding: "pending" },
  { name: "binding-error", binding: "error" },
  { name: "disconnected", binding: "missing" },
  { name: "status-error", statusError: true },
  { name: "capability-error", capability: "error" },
  { name: "capability-loading", capability: "loading" },
  { name: "unsupported", capability: "unsupported" },
  { name: "unpublished", unpublished: true },
  { name: "ahead-one", ahead: 1 },
  { name: "ahead-many", ahead: 4 },
  { name: "closed", historical: "closed" },
  { name: "merged", historical: "merged" },
  { name: "live", live: true },
  { name: "upstream", upstream: true },
  { name: "stacked", stacked: true },
  { name: "merge-request", provider: "gitlab" },
  { name: "review", review: true, preflight: ready },
  { name: "review-loading", review: true, preflight: { status: "loading" } },
  { name: "review-failed", review: true, preflight: { status: "error" } },
  { name: "review-empty", review: true, preflight: { ...ready, commits: 0 } },
  { name: "review-amend", review: true, preflight: { ...ready, missing: "tip", missingCount: 1 } },
  { name: "review-rebase", review: true, preflight: { ...ready, commits: 2, missing: "many", missingCount: 2 } },
  { name: "review-upload", review: true, live: true },
  { name: "review-patchset", review: true, live: true, revision: 4 },
  { name: "review-uploaded", review: true, live: true, revision: 4, uploaded: true },
  { name: "generate-pending", generatePending: true },
  { name: "generate-error", generateError: true },
  { name: "create-pending", createPending: true },
  { name: "create-error", createError: true },
  { name: "narrow-rtl", width: 352, rtl: true, branch: "feature/checkout-summary-with-a-long-name", historical: "merged" },
];
export function prDirectory(fixture: PrFixture) {
  return `/workspace/pr-${fixture.name}`;
}
export function prContext(fixture: PrFixture): SourceControlReadContext {
  const provider = fixture.review ? "review-host" : fixture.provider ?? "github";
  return { provider, instance: provider === "github" ? "github.com" : `https://${provider}.example.test`, directory: prDirectory(fixture), repositoryId: `repo-${fixture.name}`, accountId: "fixture-account", bindingRevision: 1, primaryRemote: "origin" };
}
export function prProject(state: PrFixture, fork = false): Project {
  const { provider, instance } = prContext(state);
  const owner = fork ? "upstream" : "team";
  return { provider, instance, id: `${owner}/app`, owner, name: "app", url: `https://forge.example.test/${owner}/app`, defaultBranch: fork ? "trunk" : "main", defaultBranchSha: fork ? "b".repeat(40) : undefined };
}
export function prChange(state: PrFixture, number = 42): ChangeRequest {
  const project = prProject(state);
  return {
    provider: project.provider, instance: project.instance, project, id: `${project.id}#${number}`, number,
    title: "Refine the checkout preview", url: `${project.url}/pull/${number}`, state: state.historical ?? "open", draft: state.name === "closed",
    base: state.base ?? "main", head: state.branch ?? PR_BRANCH, revisionNumber: state.revision,
  };
}
export function prStatus(state: PrFixture): SourceControlStatus {
  const project = prProject(state);
  return {
    connected: !state.binding, identity: prContext(state), project, branch: state.branch ?? PR_BRANCH,
    changeRequest: state.historical || state.live ? prChange(state) : null,
    repo: { ...project, repo: project.name }, defaultBranch: "main",
    checks: state.historical ? { state: "success", total: 3, success: 3, failure: 0, pending: 0 } : null,
    localRevision: state.review ? { sha: "a".repeat(40), changeId: null, uploadedAs: state.uploaded ? 4 : null } : undefined,
  };
}
