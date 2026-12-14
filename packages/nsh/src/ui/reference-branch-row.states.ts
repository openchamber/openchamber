import type { RepositoryChangeRequestReference, SourceControlReadContext } from "@/lib/api/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

const withBaseChange = (id: string, baseChange: boolean): SourceControlProviderDescriptor => {
  const unknown = unknownProviderDescriptor(id);
  return { ...unknown, label: id, order: 1, features: { ...unknown.features, baseChange } };
};

export const referenceBranchDescriptors = {
  changeable: withBaseChange("acme", true),
  fixed: withBaseChange("forge", false),
};

export const referenceBranchPull = (overrides: Partial<RepositoryChangeRequestReference> = {}): RepositoryChangeRequestReference => ({
  kind: "pull",
  provider: "acme",
  number: 12,
  title: "Preview layout",
  url: "https://forge.example.com/acme/app/pulls/12",
  body: "",
  bodyTruncated: false,
  createdAt: null,
  updatedAt: null,
  author: { login: "octocat" },
  labels: [],
  commentCount: 0,
  sourceRepo: { owner: "acme", repo: "app", source: "origin" },
  state: "open",
  draft: false,
  head: "feature/preview-layout",
  base: "main",
  headSha: "abc1234",
  headRepo: null,
  ...overrides,
});

export const referenceBranchContext = (directory: string, provider: string): SourceControlReadContext => ({
  provider,
  instance: "forge.example.com",
  directory,
  repositoryId: `repo-${directory.split("/").pop() ?? ""}`,
  accountId: `account-${provider}`,
  bindingRevision: 1,
  primaryRemote: "origin",
});

export type ReferenceBranchRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  reference: RepositoryChangeRequestReference;
  branchHeads: boolean;
  directory: string | null;
  branchWriteAccess?: boolean;
  withOnChanged: boolean;
  descriptor: SourceControlProviderDescriptor;
  bound: boolean;
};

const state = (id: string, patch: Partial<ReferenceBranchRowState> = {}): ReferenceBranchRowState => ({
  id: `reference-branch-row-${id}`,
  width: 360,
  direction: "ltr",
  reference: referenceBranchPull(),
  branchHeads: true,
  directory: `/work/${id}`,
  branchWriteAccess: true,
  withOnChanged: true,
  descriptor: referenceBranchDescriptors.changeable,
  bound: true,
  ...patch,
});

export const referenceBranchRowStates: readonly ReferenceBranchRowState[] = [
  state("heads", { branchWriteAccess: false }),
  state("base-only", { branchHeads: false, branchWriteAccess: false }),
  state("changeable"),
  state("base-only-changeable", { branchHeads: false }),
  state("linked", { reference: referenceBranchPull({ linked: true }) }),
  state("write-unknown", { branchWriteAccess: undefined }),
  state("host-cannot-change", { reference: referenceBranchPull({ provider: "forge" }), descriptor: referenceBranchDescriptors.fixed }),
  state("no-context", { bound: false }),
  state("no-directory", { directory: null, bound: false }),
  state("no-refresh", { withOnChanged: false }),
  state("narrow", { width: 180, reference: referenceBranchPull({ head: "feature/a-very-long-branch-name-that-cannot-fit", base: "release/2026-long-base" }) }),
  state("rtl", { direction: "rtl" }),
];

export const referenceBranchRowCanChange = (id: string) =>
  ["changeable", "base-only-changeable", "narrow", "rtl"].some((name) => id === `reference-branch-row-${name}`);
