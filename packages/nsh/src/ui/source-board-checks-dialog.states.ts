import type { RepositoryChangeRequestReference, SourceControlReadContext } from "@/lib/api/types";
import type { CI, CIRun } from "@/lib/source-control/types";

const identity = { provider: "github", instance: "github.com" };
export const checkContext: SourceControlReadContext = { ...identity, directory: "/work/app", repositoryId: "repo-1", accountId: "fixture-account", bindingRevision: 1, primaryRemote: "origin" };
export const checkPull = (number: number): RepositoryChangeRequestReference => ({
  kind: "pull", provider: "github", number, title: "Login flow", url: `https://github.com/acme/app/pull/${number}`, body: "", bodyTruncated: false,
  createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0, sourceRepo: { owner: "acme", repo: "app", source: "origin" },
  state: "open", draft: false, head: "feature", base: "main", headSha: "abcdef", headRepo: null,
});
const build: CIRun = { ...identity, id: "12", name: "build", status: "completed", conclusion: "success", completedAt: "2026-12-10T12:00:00Z" };
const pending: CIRun = { ...identity, id: "status:ci/hardware", name: "ci/hardware", status: "in_progress" };
const passed: CIRun = { ...pending, status: "completed", conclusion: "success" };
const failed: CIRun = { ...build, id: "failure", name: "lint — Перевірка", conclusion: "failure", job: { steps: [{ name: "Lint", status: "completed", conclusion: "failure" }] } };
const ci = (state: CI["summary"]["state"], runs: CIRun[], success: number, failure = 0, pending = 0): CI => ({
  runs, summary: { state, total: runs.length, success, failure, pending, inProgress: pending, queued: 0 },
});
export const checkAnswers = {
  running: ci("pending", [build, pending], 1, 0, 1),
  success: ci("success", [build, passed], 2),
  incomplete: ci("unknown", [build], 1),
  onlyStatus: ci("success", [passed], 1),
  failure: ci("failure", [build, failed], 1, 1),
  empty: ci("success", [], 0),
};
type State = { id: string; number: number; ci: CI | null; next?: readonly (CI | null)[]; error?: string; open: boolean; loading: boolean; attach: boolean; rtl: boolean };
const state = (id: string, number: number, options: Partial<State> = {}): State => ({
  id: `source-board-checks-dialog-${id}`, number, ci: checkAnswers.success, loading: false, open: true, attach: false, rtl: false, ...options,
});
export const checkDialogStates = [
  state("base", 40), state("running", 41, { ci: checkAnswers.running, next: [checkAnswers.success] }),
  state("only-status", 42, { ci: checkAnswers.onlyStatus }), state("partial-then-success", 43, { ci: checkAnswers.running, next: [checkAnswers.incomplete, checkAnswers.success] }),
  state("no-result", 44, { ci: null }), state("partial", 45, { ci: checkAnswers.incomplete }), state("empty", 46, { ci: checkAnswers.empty }),
  state("loading", 47, { ci: null, loading: true }), state("error", 48, { ci: null, error: "The check service did not answer." }),
  state("failure", 49, { ci: checkAnswers.failure, attach: true }), state("failure-no-attach", 50, { ci: checkAnswers.failure }),
  state("closed", 51, { open: false }), state("rtl", 52, { rtl: true, ci: checkAnswers.failure, attach: true }),
];
export const checksDialogState = (name: string) => checkDialogStates.find(({ id }) => id === name) ?? checkDialogStates[0];
