import type { ApplyPreviewRead, ApplyResult, ClassifiedApplyRefusal, SpaceApplyDialogProps } from "./space-apply-dialog";

export const SPACE_APPLY_UNIT = "space-apply-dialog";
export const SPACE_APPLY_ID = "aec012345678";
export const SPACE_APPLY_NAME = "Review notes";
export const SPACE_APPLY_BRANCH = "review-notes";

type Preview = Extract<ApplyPreviewRead, { kind: "read" }>["preview"];

const none = { count: 0, paths: [] };
const standard: Preview = {
  changedPaths: 3,
  changedBytes: 2560,
  nestedRepositories: none,
  unmerged: none,
  changesRoute: "open",
  lastApplied: null,
  newPaths: null,
  newPathsUndecided: false,
};

export const applyPreview = (patch: Partial<Preview> = {}): ApplyPreviewRead => ({
  kind: "read", preview: { ...standard, ...patch },
});

const stopped: ApplyPreviewRead = { kind: "refused", refusal: { kind: "not_running" } };
export const START_FAILURE = { code: "docker_daemon_unreachable", message: "Docker is not running." };
export const START_FAILURE_KEY = "spaces.failure.dockerNotRunning";
export const READ_FAILURE = "Could not read the space.";
export const READ_FAILURE_CODE = "space_answer_malformed";
const runningReply = (applied: Extract<ApplyResult, { kind: "applied" }>["outcome"]["applied"], kept = false): ApplyResult => ({
  kind: "applied", outcome: { applied, kept: kept ? { code: "chats_not_saved", message: "Could not save chats." } : null },
});
const refusedReply = (refusal: ClassifiedApplyRefusal): ApplyResult => ({ kind: "refused", refusal });

type FixtureProps = Pick<SpaceApplyDialogProps,
  "spaceId" | "name" | "branchNameOfSpace" | "isMobile" | "agentWorking" | "gatekeeperGone" |
  "previewRead" | "defaultAs" | "initialAction">;

export type SpaceApplyDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: FixtureProps;
  reply?: ApplyResult | "pending";
  start?: "started" | "failed" | "pending";
  replyOnce?: boolean;
};

const state = (name: string, props: FixtureProps = {}, options: Partial<Omit<SpaceApplyDialogState, "id" | "props">> = {}): SpaceApplyDialogState => ({
  id: `${SPACE_APPLY_UNIT}-${name}`,
  width: props.isMobile ? 390 : 1280,
  height: 800,
  direction: "ltr",
  locale: "en",
  ...options,
  props: { spaceId: SPACE_APPLY_ID, name: SPACE_APPLY_NAME, branchNameOfSpace: SPACE_APPLY_BRANCH, isMobile: false, previewRead: applyPreview(), ...props },
});

const refusalStates: readonly { name: string; refusal: ClassifiedApplyRefusal }[] = [
  { name: "changes-closed", refusal: { kind: "changes_closed", changesClosed: true } },
  { name: "part-thrown-away", refusal: { kind: "part_thrown_away", changesClosed: true, stillThere: { count: 3, paths: ["src/index.ts", "src/config.ts"] } } },
  { name: "ignored-in-the-way", refusal: { kind: "ignored_in_the_way", changesClosed: true, path: "cache/index.json" } },
  { name: "filtered-in-the-way", refusal: { kind: "filtered_in_the_way", changesClosed: true } },
  { name: "undecided", refusal: { kind: "undecided", changesClosed: true } },
  { name: "partly-applied", refusal: { kind: "partly_applied", changesClosed: true } },
  { name: "nothing-to-apply", refusal: { kind: "nothing_to_apply", changesClosed: false } },
  { name: "too-large", refusal: { kind: "too_large", changesClosed: false } },
  { name: "name-not-allowed", refusal: { kind: "name_not_allowed", path: "src/AUX.txt", changesClosed: false } },
  { name: "case-only-rename", refusal: { kind: "case_only_rename", path: "Readme.md", other: "README.md", changesClosed: false } },
  { name: "stopped-during-apply", refusal: { kind: "not_running", changesClosed: false } },
];

const branchExists: ClassifiedApplyRefusal = { kind: "branch_exists", branch: SPACE_APPLY_BRANCH, changesClosed: false };
const invalidBranch: ClassifiedApplyRefusal = { kind: "invalid_branch", changesClosed: false };
const successBranch = runningReply({ status: "applied", branch: SPACE_APPLY_BRANCH });

export const spaceApplyDialogStates: readonly SpaceApplyDialogState[] = [
  state("base"),
  state("closed", { spaceId: null }),
  state("loading", { previewRead: { kind: "reading" } }),
  state("empty", { previewRead: applyPreview({ changedPaths: 0, changedBytes: 0 }) }),
  state("single", { previewRead: applyPreview({ changedPaths: 1, changedBytes: 879 }) }),
  state("agent-working", { agentWorking: true }),
  state("changes", { defaultAs: "changes" }),
  state("blank-branch", { branchNameOfSpace: "" }),
  state("closed-route", { previewRead: applyPreview({ changesRoute: "closed" }) }),
  state("nothing-new", { defaultAs: "changes", previewRead: applyPreview({ lastApplied: "abc123", newPaths: 0 }) }),
  state("one-new", { previewRead: applyPreview({ lastApplied: "abc123", newPaths: 1 }) }),
  state("many-new", { previewRead: applyPreview({ lastApplied: "abc123", newPaths: 2 }) }),
  state("preview-undecided", { previewRead: applyPreview({ lastApplied: "abc123", newPathsUndecided: true }) }),
  state("warnings", { previewRead: applyPreview({
    nestedRepositories: { count: 3, paths: ["vendor/fixtures", "vendor/local"] },
    unmerged: { count: 2, paths: ["docs/guides/setup.md", "src/another-package/experimental/a-very-long-file-name-that-is-truncated-in-the-dialog.ts"] },
  }) }),
  state("stopped", { previewRead: stopped }, { start: "started" }),
  state("gatekeeper-gone", { previewRead: stopped, gatekeeperGone: true }),
  state("starting", { previewRead: stopped, initialAction: { kind: "starting" } }, { start: "pending" }),
  state("start-failed", { previewRead: stopped, initialAction: { kind: "start-failed", failureText: START_FAILURE.message } }, { start: "failed" }),
  state("read-error", { previewRead: { kind: "refused", refusal: { kind: "other", failureText: READ_FAILURE } } }),
  state("applying", { initialAction: { kind: "applying" } }, { reply: "pending" }),
  state("branch-exists", { initialAction: { kind: "refused", refusal: branchExists } }),
  state("invalid-branch", { initialAction: { kind: "refused", refusal: invalidBranch } }),
  ...refusalStates.map(({ name, refusal }) => state(name, { defaultAs: "changes", initialAction: { kind: "refused", refusal } })),
  state("branch-result", {}, { reply: successBranch }),
  state("changes-result", { defaultAs: "changes" }, { reply: runningReply({ status: "applied", appliedPaths: 1 }) }),
  state("kept-result", { defaultAs: "changes" }, { reply: runningReply({ status: "applied", appliedPaths: 2 }, true) }),
  state("retry-branch", {}, { reply: refusedReply(branchExists), replyOnce: true }),
  state("reject-changes", { defaultAs: "changes" }, { reply: refusedReply({ kind: "changes_closed", changesClosed: true }), replyOnce: true }),
  state("apply-pending", {}, { reply: "pending" }),
  state("start-pending", { previewRead: stopped }, { start: "pending" }),
  state("start-error", { previewRead: stopped }, { start: "failed" }),
  state("narrow", { isMobile: true, name: "Review the migration for the shared work queue", branchNameOfSpace: "review-the-migration-for-the-shared-work-queue" }),
  state("rtl", { name: "مراجعة التعديلات قبل حفظ التغييرات في فرع جديد", branchNameOfSpace: "space" }, { locale: "ar", direction: "rtl" }),
];

export function spaceApplyState(id: string | undefined): SpaceApplyDialogState {
  return spaceApplyDialogStates.find((entry) => entry.id === id) ?? spaceApplyDialogStates[0];
}
