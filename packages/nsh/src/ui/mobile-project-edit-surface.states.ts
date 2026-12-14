import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import type { WorktreeMetadata } from "@/types/worktree";

import type { MobileEditableProject } from "./mobile-project-edit-surface";

type Options = {
  open?: boolean;
  noProject?: boolean;
  width?: number;
  direction?: "ltr" | "rtl";
  git?: boolean;
  worktrees?: boolean;
  removing?: boolean;
  spaces?: "loading" | "empty" | "populated";
  icon?: string;
  color?: string;
  image?: "ready" | "missing";
  name?: string;
  discovery?: "pending" | "failure" | "skip";
};

function editState(name: string, options: Options = {}) {
  const id = `mobile-project-edit-surface-${name}`;
  const path = `/projects/${name}`;
  const project: MobileEditableProject | null = options.noProject ? null : {
    id, path, label: options.name ?? "Sample project", icon: options.icon ?? null, color: options.color ?? null,
    iconImage: options.image ? { mime: "image/svg+xml", source: "custom", updatedAt: 100 } : null,
    iconBackground: options.image ? "#1c2730" : null,
  };
  const worktrees: WorktreeMetadata[] = options.worktrees ? [
    { projectDirectory: path, path: `${path}/worktrees/feature`, branch: "feature", label: "Feature" },
    { projectDirectory: path, path: `${path}/worktrees/docs`, branch: "", label: "Docs" },
    { projectDirectory: path, path: `${path}/worktrees/notes`, branch: "", label: "" },
  ] : [];
  return { id, width: options.width ?? 390, height: 800, direction: options.direction ?? "ltr", project, worktrees, options };
}

export const mobileProjectEditSurfaceStates = [
  editState("default"),
  editState("closed", { open: false }),
  editState("no-project", { noProject: true }),
  editState("empty-name", { name: "  " }),
  editState("color-icon", { icon: "rocket", color: "#3e63dd" }),
  editState("legacy-color", { icon: "code", color: "keyword" }),
  editState("narrow", { width: 300, name: "A project with a long name for a narrow settings surface" }),
  editState("rtl", { width: 360, direction: "rtl", name: "مشروع الواجهة على الهاتف" }),
  editState("image", { image: "ready" }),
  editState("image-fallback", { image: "missing" }),
  editState("worktrees-empty", { git: true }),
  editState("worktrees", { worktrees: true }),
  editState("worktrees-removing", { worktrees: true, removing: true }),
  editState("spaces-loading", { git: true, spaces: "loading" }),
  editState("spaces-empty", { git: true, spaces: "empty" }),
  editState("spaces-populated", { git: true, spaces: "populated" }),
  editState("discovery-pending", { discovery: "pending" }),
  editState("discovery-failure", { discovery: "failure" }),
  editState("discovery-skipped", { image: "ready", discovery: "skip" }),
];

export const projectFixtureImage = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#7cc7fb" d="M32 8 56 32 32 56 8 32z"/></svg>`;

export const fixtureSpace = (projectDirectory: string): SpaceEntry => ({
  id: "000000000012", name: "Documentation", placeId: "local", machine: null,
  projectDirectory, directory: "/spaces/000000000012", projectFolder: { path: null, found: null },
  state: "running", stoppedIdle: false, step: null, failure: null, network: null, grants: [],
  access: "granted", needsAccess: [], accessFailures: [], damage: null, setup: null,
});
