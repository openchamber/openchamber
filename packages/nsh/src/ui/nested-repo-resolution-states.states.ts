import type { NestedRepoResolutionStatesProps } from "./nested-repo-resolution-states";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<NestedRepoResolutionStatesProps, "root" | "rootIsGitRepo" | "resolvedIsGitRepo" | "nestedRepos">;
  footer?: boolean;
  height?: number;
};

const unit = "nested-repo-resolution-states";
const root = "/workspace/project";
const baseProps: State["props"] = {
  root: null,
  rootIsGitRepo: false,
  resolvedIsGitRepo: null,
  nestedRepos: undefined,
};

function state(
  name: string,
  props: Partial<State["props"]> = {},
  frame: Partial<Pick<State, "width" | "direction" | "footer" | "height">> = {},
): State {
  return { id: `${unit}-${name}`, width: 384, direction: "ltr", props: { ...baseProps, ...props }, ...frame };
}

export const nestedRepoResolutionLocale = "de";
export const nestedRepoResolutionFrameHeight = 184;

export const nestedRepoResolutionRows = [
  [
    state("discovering"),
    state("failed", { nestedRepos: null }),
    state("checking", { nestedRepos: [`${root}/one`, `${root}/two`] }),
  ],
  [
    state("unprobed", { rootIsGitRepo: null }),
    state("root-repository", { rootIsGitRepo: true }),
    state("resolved", { resolvedIsGitRepo: true, nestedRepos: [`${root}/one`] }),
  ],
  [
    state("unsupported", { nestedRepos: "unsupported" }),
    state("empty", { resolvedIsGitRepo: false, nestedRepos: [] }),
    state("initialize", { root, nestedRepos: [] }, { footer: true }),
  ],
  [
    state("protected-root", { root: "/", nestedRepos: [] }),
    state("narrow", { nestedRepos: [] }, { width: 196 }),
    state("rtl", { nestedRepos: null }, { direction: "rtl" }),
  ],
  [
    state("low", { nestedRepos: [] }, { height: 84 }),
  ],
] as const;
