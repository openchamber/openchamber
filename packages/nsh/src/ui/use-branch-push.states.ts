import type { GitContributorDestinationCandidates, GitNetworkOperationPlan, GitPushReviewIntent, SourceControlBindingRead } from "@/lib/api/types";
import type { GitPublishContext } from "@/lib/boundGitNetworkOperation";

export const USE_BRANCH_PUSH_ID = "use-branch-push";
export const useBranchPushScenarios = [
  "ok", "tracked", "busy", "fails", "pending", "unreported", "stale", "no-directory", "invalid-review",
  "publish", "publish-ready", "contributor", "contributor-empty", "disabled",
] as const;
export type UseBranchPushScenario = typeof useBranchPushScenarios[number];

export const branchPushId = (scenario: UseBranchPushScenario) => `${USE_BRANCH_PUSH_ID}-${scenario}`;
export const branchPushWidth = (scenario: UseBranchPushScenario) => scenario === "publish" ? 216 : 360;
export const branchPushDirection = (scenario: UseBranchPushScenario) => scenario === "tracked" ? "rtl" : undefined;
export const branchPushError = "remote rejected the push";
export const branchPushReview: GitPushReviewIntent = { target: "main", topic: "sidebar", hashtags: ["ui"], wip: true, private: true };
export const branchPushReviewFor = (scenario: UseBranchPushScenario): GitPushReviewIntent =>
  scenario === "invalid-review" ? { ...branchPushReview, topic: "invalid topic" } : branchPushReview;

const endpoint = { displayUrl: "https://example.com/team/repo.git", fingerprint: "f".repeat(64) };

export function branchPushContext(scenario: UseBranchPushScenario): GitPublishContext {
  const current = scenario === "publish" ? "feature/sidebar-layout-for-a-long-project-name" : "feature/sidebar";
  const repositoryId = branchPushId(scenario);
  const remotes = (scenario === "publish" ? ["origin", "backup"] : ["origin"])
    .map((name) => ({ name, fetch: endpoint, push: endpoint }));
  const bindingRead: SourceControlBindingRead = {
    status: "bound",
    revision: 1,
    repository: { repositoryId, configRevision: "config-one", bare: false, remotes },
    binding: {
      repositoryId, revision: 1, state: "bound", configRevision: "config-one", auxiliary: [],
      providers: scenario === "ok" ? [{
        provider: "review-host", instance: "https://review.example.com", accountId: "fixture",
        primaryRemote: "origin", readiness: "ready", endpoint,
      }] : [],
      remotes: remotes.map((remote) => ({ ...remote, mode: "managed", credentialId: "fixture", readiness: "ready" })),
    },
  };
  return {
    action: "push", directory: `/work/${repositoryId}`, runtime: "fixture", bindingRead,
    status: { current, tracking: scenario === "tracked" ? "origin/published" : scenario === "publish-ready" ? "missing/sidebar" : null, ahead: 1, behind: 0, files: [], isClean: true },
    branches: { all: [current, "remotes/origin/main"], current, branches: {} },
  };
}

export function branchPushDestinations(scenario: UseBranchPushScenario): GitContributorDestinationCandidates {
  if (scenario !== "contributor" && scenario !== "contributor-empty") return { kind: "ordinary" };
  return {
    kind: "contributor", repositoryId: branchPushId(scenario), bindingRevision: 1,
    configRevision: "config-one", provenanceRevision: 1,
    candidates: scenario === "contributor-empty" ? [] : [{
      remote: { name: "origin", endpoint }, transportMode: "managed", classification: "own-fork",
    }],
  };
}

export function branchPushPlan(scenario: UseBranchPushScenario, destinationRef: string): GitNetworkOperationPlan {
  const { status, bindingRead } = branchPushContext(scenario);
  return {
    operationId: `${branchPushId(scenario)}-operation`, runtimeIdentity: { id: "fixture", platform: "web" },
    state: "planned", completedSteps: [],
    transport: { mode: "managed", verification: { status: "verified", method: "credential" } },
    target: {
      operation: "push", repositoryId: bindingRead.repository.repositoryId, bindingRevision: bindingRead.revision,
      configRevision: bindingRead.repository.configRevision, remote: { name: "origin", endpoint },
      sourceRef: `refs/heads/${status.current}`, destinationRef,
    },
  };
}
