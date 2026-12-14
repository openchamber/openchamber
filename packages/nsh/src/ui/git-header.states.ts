import type { CISummary, GitHubPullRequest, GitIdentityProfile, GitRemote, GitStatus, PullRequestStack } from "@/lib/api/types";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

export type GitHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  status: GitStatus | null;
  worktree?: boolean;
  pullRequest?: GitHubPullRequest;
  prChecks?: CISummary;
  pullRequestStack?: PullRequestStack;
  activeIdentity: GitIdentityProfile | null;
  identities: GitIdentityProfile[];
  attention?: boolean;
  applying?: boolean;
  repositoryName?: string;
  repositoryOptions?: string[];
  menus?: boolean;
  remotes?: GitRemote[];
  inapplicableIds?: string[];
  reviewSubmitting?: boolean;
  directory?: string;
  isolated?: boolean;
  panel?: boolean;
  mobile?: boolean;
};

export const GIT_HEADER_PROVIDERS: readonly SourceControlProviderDescriptor[] = [
  {
    ...unknownProviderDescriptor("github"),
    id: "github",
    label: "GitHub",
    order: 0,
    icon: { sprite: "github", filledSprite: "github-fill" },
    instances: {
      format: "host", defaultInstance: "github.com", multiple: true, allowLoopbackHttp: false, allowPort: false,
      reserved: ["github.com"], placeholder: "https://github.example.com",
    },
    urls: {
      changeRequest: ["/{owner}/{repo}/pull/{number}"], issue: ["/{owner}/{repo}/issues/{number}"],
      discussion: ["/{owner}/{repo}/discussions/{number}"], commit: ["/{owner}/{repo}/commit/{sha}"], user: ["/{user}"],
    },
  },
  {
    ...unknownProviderDescriptor("gitlab"),
    id: "gitlab",
    label: "GitLab",
    order: 1,
    terminology: {
      changeRequest: "mergeRequest", changeRequestPrefix: "!", issuePrefix: "#",
      sharedNumberSpace: false, abbreviation: "MR", promptNoun: "merge request", ci: "pipeline",
    },
    icon: { sprite: "gitlab" },
    repository: { nestedNamespaces: true },
    instances: {
      format: "origin", defaultInstance: "https://gitlab.com", multiple: true, allowLoopbackHttp: true, allowPort: true,
      reserved: [], placeholder: "https://gitlab.example.com",
    },
    urls: {
      changeRequest: ["/{namespace+}/{repo}/-/merge_requests/{number}"],
      issue: ["/{namespace+}/{repo}/-/issues/{number}"],
      discussion: [],
      commit: ["/{namespace+}/{repo}/-/commit/{sha}"], user: ["/{user}"],
    },
  },
];

export const GIT_HEADER_INAPPLICABLE_HOST = "gitlab.example.com";

export const gitHeaderApplicability = (state: GitHeaderState) => (identity: GitIdentityProfile): IdentityApplicability =>
  state.inapplicableIds?.includes(identity.id)
    ? { applicable: false, reason: "host", host: GIT_HEADER_INAPPLICABLE_HOST }
    : { applicable: true };

const remote = (name: string, fetchUrl: string): GitRemote => ({ name, fetchUrl, pushUrl: fetchUrl });

export const GIT_HEADER_DIRECTORY = "/work/openchamber";
export const GIT_HEADER_SPACE_DIRECTORY = "/spaces/0123456789ab/work/openchamber";
export const GIT_HEADER_ATTENTION_KEY = "gitView.header.noIdentity";

const status = (overrides: Partial<GitStatus> = {}): GitStatus => ({
  current: "feature/sidebar-badges",
  tracking: "origin/feature/sidebar-badges",
  ahead: 0,
  behind: 0,
  files: [],
  isClean: true,
  ...overrides,
});

const work: GitIdentityProfile = {
  id: "work", name: "Work", userName: "Dev", userEmail: "dev@acme.test", icon: "briefcase", color: "keyword",
};
const personal: GitIdentityProfile = {
  id: "personal", name: "Personal", userName: "Dev", userEmail: "", icon: "heart", color: "success",
};

const pullRequest: GitHubPullRequest = {
  number: 482, title: "Sidebar badges", url: "https://github.com/acme/app/pull/482", state: "open", draft: false,
  base: "main", head: "feature/sidebar-badges", mergeable: true, mergeableState: "clean",
};

const checks: CISummary = { state: "success", total: 4, success: 4, failure: 0, pending: 0 };

const stack: PullRequestStack = {
  number: null, base: "main",
  layers: [
    { number: 481, title: "Store", url: "https://github.com/acme/app/pull/481", state: "open", draft: false, head: "store" },
    { number: 482, title: "Sidebar badges", url: "https://github.com/acme/app/pull/482", state: "open", draft: false, head: "feature/sidebar-badges" },
  ],
};

const base = { width: 520, direction: "ltr" as const, activeIdentity: work, identities: [work, personal] };

export const gitHeaderStates: readonly GitHeaderState[] = [
  { ...base, id: "git-header-base", status: status() },
  { ...base, id: "git-header-upstream", status: status({ upstreamComparison: { remote: "upstream", branch: "main", ahead: 3, behind: 12 } }) },
  { ...base, id: "git-header-synced", status: status({ upstreamComparison: { remote: "upstream", branch: "main", ahead: 0, behind: 0 } }) },
  { ...base, id: "git-header-pr", status: status(), pullRequest, prChecks: checks, pullRequestStack: stack },
  { ...base, id: "git-header-pr-failing", status: status(), pullRequest, prChecks: { ...checks, state: "failure", success: 3, failure: 1 } },
  { ...base, id: "git-header-menus", status: status(), menus: true, repositoryName: "acme/app" },
  { ...base, id: "git-header-attention", status: status(), activeIdentity: null, attention: true },
  { ...base, id: "git-header-applying", status: status(), applying: true },
  { ...base, id: "git-header-no-identities", status: status(), activeIdentity: null, identities: [] },
  { ...base, id: "git-header-repositories", status: status(), repositoryOptions: [GIT_HEADER_DIRECTORY, `${GIT_HEADER_DIRECTORY}/packages/vendor`] },
  { ...base, id: "git-header-worktree", status: status(), worktree: true },
  { ...base, id: "git-header-no-status", status: null },
  { ...base, id: "git-header-repository-link", status: status(), remotes: [remote("origin", "git@github.com:me/project.git")] },
  { ...base, id: "git-header-menus-repository-link", status: status(), menus: true, remotes: [remote("origin", "git@gitlab.com:me/project.git")] },
  { ...base, id: "git-header-other-host", status: status(), remotes: [remote("origin", "https://example.com/team/project.git")] },
  { ...base, id: "git-header-inapplicable", status: status(), inapplicableIds: ["personal"] },
  { ...base, id: "git-header-review-submitting", status: status(), menus: true, reviewSubmitting: true },
  { ...base, id: "git-header-pr-draft", status: status(), pullRequest: { ...pullRequest, draft: true }, prChecks: { ...checks, state: "pending", success: 2, pending: 2 } },
  { ...base, id: "git-header-isolated", directory: GIT_HEADER_SPACE_DIRECTORY, isolated: true, status: status({ ahead: 2 }), menus: true },
  { ...base, id: "git-header-panel", width: 640, panel: true, menus: true, status: status({ upstreamComparison: { remote: "upstream", branch: "main", ahead: 3, behind: 12 } }), pullRequest },
  { ...base, id: "git-header-panel-worktree", width: 640, panel: true, worktree: true, status: status() },
  { ...base, id: "git-header-narrow", width: 280, status: status({ upstreamComparison: { remote: "upstream", branch: "main", ahead: 3, behind: 12 } }), pullRequest },
  { ...base, id: "git-header-rtl", direction: "rtl", status: status({ upstreamComparison: { remote: "upstream", branch: "main", ahead: 1, behind: 0 } }), pullRequest },
];

export const gitHeaderMobileStates: readonly GitHeaderState[] = [
  { ...base, id: "git-header-mobile-worktree", width: 360, worktree: true, mobile: true, status: status() },
  { ...base, id: "git-header-mobile", width: 360, mobile: true, status: status(), pullRequest },
];

export function gitHeaderFrames(param: string | null | undefined): readonly GitHeaderState[] {
  const only = [...gitHeaderStates, ...gitHeaderMobileStates].find((state) => state.id === param);
  return only ? [only] : gitHeaderStates;
}
