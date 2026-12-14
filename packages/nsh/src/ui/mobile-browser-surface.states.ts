import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";

type State = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  effectiveDirectory?: string;
  draftSpace?: DraftSpaceTarget;
  previewIsolation: boolean | null;
  visible: boolean;
};

export const frameSpaceId = "abcdef012345";
export const siteDirectory = `/spaces/${frameSpaceId}/example`;
export const parentDirectory = "/workspace/example";
export const defaultBrowserSurfaceState = "mobile-browser-surface-host-ready";

const state = (name: string, overrides: Partial<Omit<State, "id">>): State => ({
  id: `mobile-browser-surface-${name}`,
  width: 395,
  height: 210,
  direction: "ltr",
  effectiveDirectory: parentDirectory,
  previewIsolation: true,
  visible: true,
  ...overrides,
});

export const mobileBrowserSurfaceStates: readonly State[] = [
  state("pending", { previewIsolation: null }),
  state("unsafe", { previewIsolation: false }),
  state("unsafe-preparing", { previewIsolation: false, draftSpace: { kind: "preparing" } }),
  state("preparing", { draftSpace: { kind: "preparing" } }),
  state("space-ready", { draftSpace: { kind: "ready", directory: siteDirectory } }),
  state("host-ready", {}),
  state("hidden", { visible: false }),
  state("no-directory", { effectiveDirectory: undefined }),
  state("narrow-rtl", { direction: "rtl", width: 260, previewIsolation: false }),
];
