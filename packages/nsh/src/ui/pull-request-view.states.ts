import type { PullRequestViewProps } from "./pull-request-view";

export const pullRequestRoot = "/workspace/release";
export const pullRequestNested = `${pullRequestRoot}/packages/docs`;
const hiddenRepo = `${pullRequestRoot}/.internal`;
export const pullRequestError = "The repository could not be opened because access to its configuration was denied.";
export const pullRequestBranch = "docs/release-notes";

const repository = {
  currentDirectory: pullRequestRoot, gitDirectory: pullRequestRoot, rootIsGitRepo: true, isGitRepo: true,
  status: { current: pullRequestBranch, tracking: `origin/${pullRequestBranch}`, ahead: 2 },
  baseBranch: "main", remoteBranches: ["origin/main"],
} satisfies PullRequestViewProps;
const discovery = { currentDirectory: pullRequestRoot, gitDirectory: pullRequestRoot, rootIsGitRepo: false, isGitRepo: false };

function state(name: string, props: PullRequestViewProps, width = 600, direction: "ltr" | "rtl" = "ltr") {
  return { id: `pull-request-view-${name}`, props, width, height: 420, direction };
}

const empty = state("empty", {});
export const pullRequestViewStates = [
  empty,
  state("no-branch", { ...repository, status: null }),
  state("unreadable", { ...discovery, unreadable: { directory: pullRequestRoot, message: pullRequestError } }),
  state("discovering", discovery),
  state("discovery-failed", { ...discovery, nestedRepos: null }),
  state("not-repository", { ...discovery, nestedRepos: [] }),
  state("unsupported", { ...discovery, nestedRepos: "unsupported" }),
  state("checking-nested", { ...discovery, nestedRepos: [hiddenRepo] }),
  state("branch", repository),
  state("picker", { ...repository, repositoryOptions: [pullRequestRoot, pullRequestNested], nestedRepos: [pullRequestNested] }),
  state("nested-branch", { ...repository, rootIsGitRepo: false, gitDirectory: pullRequestNested, nestedRepos: [pullRequestNested], repositoryOptions: [pullRequestNested] }),
  state("narrow", {}, 280),
  state("rtl", {}, 320, "rtl"),
];

export function pullRequestViewFixtureState(id?: string | null) {
  return pullRequestViewStates.find((candidate) => candidate.id === id) ?? empty;
}
