import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import type {
  RepositoryChangeRequestReference,
  RepositoryDiscussionReference,
  RepositoryIssueReference,
  SourceControlReadContext,
} from "@/lib/api/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { ChangeRequestSubmitRequirement, MergeMethod, PullRequestStack, SourceControlCapabilities } from "@/lib/source-control/types";

export type SourceBoardActionsBusy = "confirm" | "merge" | "branch" | "base";

export type SourceBoardActionsLiveMerge = {
  isInMergeQueue?: boolean;
  position?: number;
  autoMerge?: boolean;
};

export type SourceBoardCapabilities = {
  mergeMethods?: MergeMethod[];
  draftChangeRequests?: boolean;
  draftConversion?: boolean;
};

export type SourceBoardActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  item: ReferencePickerItem;
  project: { id: string; path: string } | null;
  worktreeAvailable: boolean;
  stackOnTop?: boolean;
  startIn?: boolean;
  context?: boolean;
  capabilities?: SourceBoardCapabilities;
  branchWriteAccess?: boolean;
  busy?: SourceBoardActionsBusy;
  liveMerge?: SourceBoardActionsLiveMerge;
  submitRequirements?: ChangeRequestSubmitRequirement[];
  submitRequirementsUnreadable?: boolean;
  mergeable?: boolean | null;
  stack?: PullRequestStack;
};

export type SourceBoardStateMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  item: ReferencePickerItem;
  writeAccess?: boolean;
  capabilities?: SourceBoardCapabilities;
};

export type SourceBoardPullLinksState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  pull: RepositoryChangeRequestReference;
  mobile?: boolean;
};

export type SourceBoardReviewDraftState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  pull: RepositoryChangeRequestReference;
  draftAuthors: (string | null)[];
};

const withFeatures = (
  id: string,
  features: Partial<SourceControlProviderDescriptor["features"]>,
  terminology: Partial<SourceControlProviderDescriptor["terminology"]> = {},
): SourceControlProviderDescriptor => {
  const base = unknownProviderDescriptor(id);
  return { ...base, label: id, order: 0, terminology: { ...base.terminology, ...terminology }, features: { ...base.features, ...features } };
};

export const sourceBoardDescriptors: readonly SourceControlProviderDescriptor[] = [
  withFeatures("github", {
    updateBranch: true,
    rebase: true,
    issueCloseReason: true,
    issueCloseReasonWrite: true,
    changeRequestPatch: true,
    reviewDrafts: true,
    discussions: true,
  }),
  withFeatures(
    "gitlab",
    { updateBranch: true, rebase: true, changeRequestPatch: true },
    { changeRequest: "mergeRequest", changeRequestPrefix: "!", abbreviation: "MR", promptNoun: "merge request" },
  ),
  withFeatures("gerrit", { submitRequirements: true, branchHeads: false }),
];

export const sourceBoardDescriptorOf = (provider: string | null | undefined): SourceControlProviderDescriptor =>
  sourceBoardDescriptors.find((descriptor) => descriptor.id === provider) ?? unknownProviderDescriptor(provider ?? "");

export const sourceBoardDiffServing = (provider: string): "served" | "not-served" =>
  sourceBoardDescriptors.find((descriptor) => descriptor.id === provider)?.features.changeRequestPatch ? "served" : "not-served";

export const sourceBoardContextOf = (id: string, provider: string): SourceControlReadContext => ({
  provider,
  instance: provider === "github" ? "github.com" : `${provider}.example.com`,
  accountId: "account-1",
  repositoryId: "repository-1",
  bindingRevision: 1,
  directory: `/work/${id}`,
  primaryRemote: "origin",
});

export const sourceBoardCapabilitiesOf = (provider: string, capabilities: SourceBoardCapabilities): SourceControlCapabilities => ({
  identity: { provider, instance: provider === "github" ? "github.com" : `${provider}.example.com` },
  authentication: true,
  authenticationMethods: { device: { available: false }, pat: { available: true }, cli: { available: false } },
  multipleAccounts: false,
  projects: true,
  issues: true,
  changeRequests: true,
  draftChangeRequests: capabilities.draftChangeRequests ?? false,
  draftConversion: capabilities.draftConversion ?? false,
  mergeChangeRequests: (capabilities.mergeMethods?.length ?? 0) > 0,
  mergeMethods: capabilities.mergeMethods ?? [],
  ci: true,
});

const common = (number: number, title: string, provider: string) => ({
  number,
  title,
  url: `https://${provider}.example.com/example/app/pull/${number}`,
  body: "",
  bodyTruncated: false,
  createdAt: null,
  updatedAt: null,
  author: { login: "octocat" },
  labels: [],
  commentCount: 0,
  sourceRepo: { owner: "example", repo: "app", source: provider },
  provider,
});

const pull = (
  number: number,
  title: string,
  options: { provider?: string; state?: RepositoryChangeRequestReference["state"]; draft?: boolean } = {},
): RepositoryChangeRequestReference => ({
  ...common(number, title, options.provider ?? "github"),
  kind: "pull",
  state: options.state ?? "open",
  draft: options.draft ?? false,
  head: `feature/${number}`,
  base: "main",
  headSha: "0123456789abcdef0123456789abcdef01234567",
  headRepo: null,
});

const issue = (number: number, title: string, options: { provider?: string; state?: RepositoryIssueReference["state"] } = {}): RepositoryIssueReference => ({
  ...common(number, title, options.provider ?? "github"),
  kind: "issue",
  state: options.state ?? "open",
});

const discussion = (number: number, title: string, state: RepositoryDiscussionReference["state"]): RepositoryDiscussionReference => ({
  ...common(number, title, "github"),
  kind: "discussion",
  state,
  answered: null,
  upvotes: 0,
  locked: false,
  category: { name: "Q&A", emoji: null, answerable: true },
});

const repository = (reference: RepositoryChangeRequestReference | RepositoryIssueReference | RepositoryDiscussionReference): ReferencePickerItem => ({
  source: "repository",
  reference,
});

const project = { id: "project-app", path: "/work/app" };
const allMethods: MergeMethod[] = ["merge", "squash", "rebase"];
const satisfied: ChangeRequestSubmitRequirement[] = [{ name: "Code-Review", status: "satisfied" }];

export const sourceBoardActionsStates: readonly SourceBoardActionsState[] = [
  { id: "board-pull", width: 560, direction: "ltr", item: repository(pull(12, "Fix the sidebar sync")), project, worktreeAvailable: true, stackOnTop: true },
  { id: "board-stack", width: 560, direction: "ltr", item: repository(pull(13, "Port the composer")), project: null, worktreeAvailable: false, stackOnTop: true },
  { id: "board-issue", width: 560, direction: "ltr", item: repository(issue(14, "Crash on start")), project, worktreeAvailable: false },
  { id: "board-start-in", width: 560, direction: "ltr", item: repository(issue(15, "Docs")), project, worktreeAvailable: true, startIn: true },
  { id: "board-narrow", width: 240, direction: "ltr", item: repository(pull(16, "Narrow")), project, worktreeAvailable: true, stackOnTop: true },
  { id: "board-rtl", width: 560, direction: "rtl", item: repository(pull(17, "RTL")), project: null, worktreeAvailable: false, stackOnTop: true },
  {
    id: "board-merge",
    width: 640,
    direction: "ltr",
    item: repository(pull(20, "Merge with a method menu")),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: allMethods },
    branchWriteAccess: true,
  },
  {
    id: "board-merge-single",
    width: 560,
    direction: "ltr",
    item: repository(pull(21, "One merge method")),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["merge"] },
    branchWriteAccess: false,
  },
  {
    id: "board-merge-busy",
    width: 640,
    direction: "ltr",
    item: repository(pull(22, "Merging")),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["merge", "squash"] },
    branchWriteAccess: true,
    busy: "merge",
  },
  {
    id: "board-branch-busy",
    width: 560,
    direction: "ltr",
    item: repository(pull(23, "Updating the branch")),
    project: null,
    worktreeAvailable: false,
    context: true,
    branchWriteAccess: true,
    busy: "branch",
  },
  {
    id: "board-queue",
    width: 560,
    direction: "ltr",
    item: repository(pull(24, "Queued")),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["squash"] },
    branchWriteAccess: true,
    liveMerge: { isInMergeQueue: true, position: 3 },
  },
  {
    id: "board-queue-unknown",
    width: 560,
    direction: "ltr",
    item: repository(pull(25, "Queued without a position")),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["squash"] },
    liveMerge: { isInMergeQueue: true },
  },
  {
    id: "board-auto-merge",
    width: 560,
    direction: "ltr",
    item: repository(pull(26, "Auto merge")),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["squash"] },
    liveMerge: { autoMerge: true },
  },
  {
    id: "board-submit-needs",
    width: 560,
    direction: "ltr",
    item: repository(pull(27, "Submit with unmet requirements", { provider: "gerrit" })),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["submit"] },
    submitRequirements: [
      { name: "Code-Review", status: "unsatisfied", description: "Needs a +2 from a maintainer" },
      { name: "Verified-By-The-Continuous-Integration-Pipeline", status: "error" },
      { name: "No-Unresolved-Comments", status: "satisfied" },
    ],
    mergeable: true,
  },
  {
    id: "board-submit-unreadable",
    width: 560,
    direction: "ltr",
    item: repository(pull(28, "Submit requirements unreadable", { provider: "gerrit" })),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["submit"] },
    submitRequirementsUnreadable: true,
  },
  {
    id: "board-submit-blocked",
    width: 560,
    direction: "ltr",
    item: repository(pull(29, "Not submittable", { provider: "gerrit" })),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["submit"] },
    submitRequirements: satisfied,
    mergeable: false,
  },
  {
    id: "board-submit-below",
    width: 560,
    direction: "ltr",
    item: repository(pull(30, "Submit with the chain below", { provider: "gerrit" })),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: ["submit"] },
    submitRequirements: satisfied,
    mergeable: true,
    stack: {
      number: null,
      base: "main",
      layers: [
        { number: 31, title: "Bottom", url: "https://gerrit.example.com/31", state: "open", draft: false, head: "feature/31" },
        { number: 32, title: "Middle", url: "https://gerrit.example.com/32", state: "open", draft: false, head: "feature/32" },
        { number: 30, title: "Top", url: "https://gerrit.example.com/30", state: "open", draft: false, head: "feature/30" },
      ],
    },
  },
  {
    id: "board-merge-request",
    width: 640,
    direction: "ltr",
    item: repository(pull(34, "A merge request", { provider: "gitlab" })),
    project,
    worktreeAvailable: true,
    context: true,
    capabilities: { mergeMethods: ["merge", "squash"] },
    branchWriteAccess: true,
  },
  {
    id: "board-draft",
    width: 560,
    direction: "ltr",
    item: repository(pull(33, "A draft", { draft: true })),
    project: null,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: allMethods },
    branchWriteAccess: true,
  },
  {
    id: "board-merge-rtl",
    width: 640,
    direction: "rtl",
    item: repository(pull(35, "Merge in RTL")),
    project,
    worktreeAvailable: true,
    context: true,
    capabilities: { mergeMethods: allMethods },
    branchWriteAccess: true,
  },
  {
    id: "board-merge-narrow",
    width: 240,
    direction: "ltr",
    item: repository(pull(36, "Merge narrow")),
    project,
    worktreeAvailable: false,
    context: true,
    capabilities: { mergeMethods: allMethods },
    branchWriteAccess: true,
  },
];

export const sourceBoardStateMenuStates: readonly SourceBoardStateMenuState[] = [
  { id: "menu-pull-open", width: 320, direction: "ltr", item: repository(pull(40, "Open pull")), capabilities: { draftConversion: true, draftChangeRequests: true } },
  { id: "menu-pull-draft", width: 320, direction: "ltr", item: repository(pull(41, "Draft pull", { draft: true })), capabilities: { draftConversion: true, draftChangeRequests: true }, writeAccess: false },
  { id: "menu-pull-plain", width: 320, direction: "ltr", item: repository(pull(42, "Plain pull")), capabilities: {} },
  { id: "menu-pull-closed", width: 320, direction: "ltr", item: repository(pull(43, "Closed pull", { state: "closed" })) },
  { id: "menu-pull-merged", width: 320, direction: "ltr", item: repository(pull(44, "Merged pull", { state: "merged" })) },
  { id: "menu-merge-request", width: 320, direction: "ltr", item: repository(pull(45, "Merge request", { provider: "gitlab" })), capabilities: {} },
  { id: "menu-issue-reasons", width: 320, direction: "ltr", item: repository(issue(46, "Issue with reasons")), writeAccess: true },
  { id: "menu-issue-no-write", width: 320, direction: "ltr", item: repository(issue(47, "Issue without write access")), writeAccess: false },
  { id: "menu-issue-plain", width: 320, direction: "ltr", item: repository(issue(48, "Issue on a host without reasons", { provider: "gitlab" })) },
  { id: "menu-issue-closed", width: 320, direction: "ltr", item: repository(issue(49, "Closed issue", { state: "completed" })) },
  { id: "menu-discussion-open", width: 320, direction: "ltr", item: repository(discussion(50, "Open discussion", "open")) },
  { id: "menu-discussion-closed", width: 320, direction: "rtl", item: repository(discussion(51, "Resolved discussion", "resolved")) },
];

export const sourceBoardPullLinksStates: readonly SourceBoardPullLinksState[] = [
  { id: "links-pull", width: 560, direction: "ltr", pull: pull(60, "Links") },
  { id: "links-mobile", width: 560, direction: "ltr", pull: pull(61, "Links on mobile"), mobile: true },
  { id: "links-not-served", width: 560, direction: "ltr", pull: pull(62, "Links on a host without a diff", { provider: "gerrit" }) },
  { id: "links-rtl", width: 560, direction: "rtl", pull: pull(63, "Links in RTL") },
];

export const sourceBoardReviewDraftStates: readonly SourceBoardReviewDraftState[] = [
  { id: "draft-one", width: 560, direction: "ltr", pull: pull(70, "One draft comment"), draftAuthors: ["octocat"] },
  { id: "draft-many", width: 560, direction: "ltr", pull: pull(71, "Draft comments"), draftAuthors: [null, null, null] },
  { id: "draft-none", width: 560, direction: "ltr", pull: pull(72, "No draft"), draftAuthors: [] },
];

const isPull = (item: ReferencePickerItem) => item.source === "repository" && item.reference.kind === "pull";

export const sourceBoardActionsMenuItems = (state: SourceBoardActionsState): string[] => {
  if (!state.project) return [];
  const stackable = state.stackOnTop && isPull(state.item) && sourceBoardDescriptorOf(state.item.source === "repository" ? state.item.reference.provider : null).features.branchHeads;
  return ["attach-new-session", ...(state.worktreeAvailable ? ["attach-worktree"] : []), ...(state.worktreeAvailable && stackable ? ["attach-stack-on-top"] : [])];
};

export const sourceBoardStateMenuItemIds = (state: SourceBoardStateMenuState): string[] => {
  if (state.item.source !== "repository") return [];
  const reference = state.item.reference;
  if (reference.kind === "discussion") {
    return reference.state === "open" ? ["close-resolved", "close-outdated", "close-duplicate"] : ["reopen"];
  }
  if (reference.state === "merged") return [];
  const openPull = reference.kind === "pull" && reference.state === "open" ? reference : null;
  const descriptor = sourceBoardDescriptorOf(reference.provider);
  const asksReason =
    state.writeAccess !== false &&
    reference.kind === "issue" &&
    reference.state === "open" &&
    descriptor.features.issueCloseReason &&
    descriptor.features.issueCloseReasonWrite;
  return [
    ...(openPull?.draft && state.capabilities?.draftChangeRequests ? ["mark-ready"] : []),
    ...(openPull && !openPull.draft && state.capabilities?.draftConversion ? ["convert-draft"] : []),
    ...(asksReason ? ["close-completed", "close-not-planned", "close-duplicate"] : ["state"]),
  ];
};
