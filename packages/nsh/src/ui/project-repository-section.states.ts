import type { ProjectEntry } from "@/lib/api/types";
import type { ProjectIdentityView } from "@/lib/projectIdentityApi";

import type { ProjectRepositorySectionProps } from "./project-repository-section";

export type ProjectRepositorySectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: ProjectRepositorySectionProps;
  sharedProjects?: string;
};

export const projectRepositoryFixtureLocale = "fr";

export const repositoryFixtureProjects: ProjectEntry[] = [
  { id: "checkout-labeled", path: "/work/app-labeled", label: "  Main checkout  " },
  { id: "checkout-no-label", path: "/work/app-qa", label: "   " },
  { id: "checkout-legacy-id", path: "/work/app-release", label: "Release checkout" },
  { id: "checkout-long", path: "/work/app-localization", label: "Copie de travail pour la préparation des versions et la validation des traductions" },
];

const gitIdentity = {
  kind: "git",
  id: "git_1",
  remote: { name: "origin", url: "github.com/acme/app" },
  subpath: "",
} satisfies NonNullable<ProjectIdentityView["identity"]>;

const ready = (identity: ProjectIdentityView["identity"], sharedWith: string[] = []) =>
  ({ state: "ready", view: { identity, sharedWith } }) as const;

function state(
  name: string,
  load?: ProjectRepositorySectionProps["load"],
  sharedProjects?: string,
  width = 520,
  direction: "ltr" | "rtl" = "ltr",
): ProjectRepositorySectionState {
  const id = `project-repository-section-${name}`;
  return { id, width, direction, props: { projectRef: { id, path: `/work/${name}` }, load }, sharedProjects };
}

export const projectRepositorySectionStates: readonly ProjectRepositorySectionState[] = [
  state("default"),
  state("loading", { state: "loading" }),
  state("failed", { state: "failed" }),
  state("git-unshared", ready(gitIdentity)),
  state("upstream-unshared", ready({ ...gitIdentity, upstream: "github.com/other/app" })),
  state("path", ready({ kind: "path", id: "path_1" })),
  state("no-identity", ready(null)),
  state("shared-unknown", ready(gitIdentity, ["/work/app-second"]), "/work/app-second"),
  state(
    "shared-projects",
    ready(gitIdentity, ["checkout-labeled", "checkout-no-label", "path_L3dvcmsvYXBwLXJlbGVhc2U", "missing-checkout"]),
    "Main checkout, /work/app-qa, Release checkout, missing-checkout",
  ),
  state(
    "narrow",
    ready(gitIdentity, ["checkout-long"]),
    "Copie de travail pour la préparation des versions et la validation des traductions",
    240,
  ),
  state("rtl", ready(gitIdentity, ["checkout-labeled"]), "Main checkout", 520, "rtl"),
];
