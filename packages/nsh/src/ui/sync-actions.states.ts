import type { GitRemote } from "@/lib/api/types";

type StateProps = {
  syncAction: "fetch" | "pull" | "sync" | "publish" | null;
  remotes: GitRemote[];
  disabled: boolean;
  currentBranch?: string;
  hasTracking?: boolean;
  trackingRemoteName?: string;
  aheadCount?: number;
  behindCount?: number;
  hasUncommittedChanges?: boolean;
  choosesPushDestination?: boolean;
  removingRemoteName?: string;
};

type StateOptions = {
  width?: number;
  direction?: "ltr" | "rtl";
  density?: "compact" | "tight";
  defaultMenuOpen?: boolean;
  canRemove?: boolean;
};

function remote(name: string, repository = "app"): GitRemote {
  const url = `git@example.com:team/${repository}.git`;
  return { name, fetchUrl: url, pushUrl: url };
}

const origin = remote("origin");
const upstream = remote("upstream", "plateforme-de-synchronisation-et-outils-de-deploiement-pour-les-projets");
const tracked: StateProps = {
  syncAction: null,
  remotes: [upstream, origin],
  currentBranch: "main",
  disabled: false,
  hasTracking: true,
  trackingRemoteName: "origin",
  aheadCount: 1,
  behindCount: 2,
};

function state(name: string, props: Partial<StateProps> = {}, options: StateOptions = {}) {
  return {
    id: `sync-actions-${name}`,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    density: options.density,
    defaultMenuOpen: options.defaultMenuOpen,
    canRemove: options.canRemove ?? true,
    props: { ...tracked, ...props },
  };
}

export const syncActionsStates = [
  state("tracked"),
  state("idle", { aheadCount: 0, behindCount: 0 }),
  state("dirty-behind", { hasUncommittedChanges: true }),
  state("ahead", { behindCount: 0 }),
  state("behind", { aheadCount: 0 }),
  state("dirty-ahead", { behindCount: 0, hasUncommittedChanges: true }),
  state("missing-remote", { trackingRemoteName: "missing" }),
  state("detached", { currentBranch: "HEAD", hasTracking: false, trackingRemoteName: undefined }),
  state("no-branch", { currentBranch: undefined }),
  state("publish", { hasTracking: false, trackingRemoteName: undefined, aheadCount: 0, behindCount: 0 }),
  state("push-to", { hasTracking: false, trackingRemoteName: undefined, aheadCount: 0, behindCount: 0, choosesPushDestination: true }),
  state("empty", { remotes: [] }),
  state("disabled", { disabled: true }),
  state("syncing", { syncAction: "sync" }),
  state("publishing", { syncAction: "publish", hasTracking: false, aheadCount: 0, behindCount: 0 }),
  state("fetching", { syncAction: "fetch" }),
  state("pulling", { syncAction: "pull" }),
  state("removing", { removingRemoteName: upstream.name }),
  state("narrow", {}, { width: 116, density: "compact" }),
  state("tight", {}, { width: 64, density: "tight" }),
  state("compact-idle", { aheadCount: 0, behindCount: 0 }, { width: 116, density: "compact" }),
  state("rtl", {}, { direction: "rtl" }),
  state("scrolling", {
    remotes: [origin, ...Array.from({ length: 9 }, (_, index) => remote(`fork-${index + 1}`))],
  }, { canRemove: false }),
  state("menu", {}, { defaultMenuOpen: true }),
];
