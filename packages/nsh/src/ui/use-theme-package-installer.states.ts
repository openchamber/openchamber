import type { Theme } from "@/types/theme";

const UNIT = "use-theme-package-installer";

const modes = [
  "fresh", "replace", "busy", "invalid", "locked", "changed", "connection",
  "size", "source", "download", "save", "unsupported",
] as const;

export type InstallerMode = (typeof modes)[number];

type InstallerState = {
  id: string;
  start: "idle" | "link" | "install";
  mode: InstallerMode;
  width: number;
  height: number;
  locale: "en" | "ar";
  url: string;
  staleLink?: boolean;
  nextURL?: string;
};

export const installerFixtureData = {
  name: "Mountain Light",
  digest: "fixture-package-digest",
  id: "mountain-light",
  revision: "fixture-theme-revision",
  url: "https://openchamber.dev/themes/mountain-light.octheme",
};

function state(suffix: string, start: InstallerState["start"], mode: InstallerMode = "fresh", overrides?: Partial<InstallerState>): InstallerState {
  return { id: suffix ? `${UNIT}-${suffix}` : UNIT, start, mode, width: 1280, height: 800, locale: "en", url: installerFixtureData.url, ...overrides };
}

export const themePackageInstallerStates = [
  state("", "link", "replace"),
  state("idle", "idle"),
  state("link-stale", "link", "fresh", { staleLink: true }),
  state("link-queued", "link", "fresh", { nextURL: "https://community.openchamber.dev/themes/forest.octheme" }),
  state("narrow", "link", "fresh", { width: 390 }),
  state("rtl", "link", "fresh", {
    locale: "ar",
    url: "https://mountain-light-community-themes.openchamber.dev/collections/mountain-light.octheme",
  }),
  state("link-unparsed", "link", "source", { url: "openchamber.dev/themes/mountain-light.octheme" }),
  ...modes.map((mode) => state(mode === "fresh" ? "success" : mode, "install", mode)),
];

export function installerStateFor(id: string) {
  return themePackageInstallerStates.find((state) => state.id === id) ?? themePackageInstallerStates[0];
}

export function installerPreview(mode: InstallerMode, theme: Theme) {
  const { digest, id, name, revision } = installerFixtureData;
  return {
    theme: mode === "invalid" ? {} : theme,
    digest,
    conflict: mode === "replace" || mode === "locked" ? { id, name, revision, locked: mode === "locked" } : null,
  };
}

export function installerInspectionError(mode: InstallerMode) {
  return mode === "size" || mode === "source" || mode === "download" || mode === "save" ? mode : null;
}

export const installerFixtureIDs = {
  start: `${UNIT}-start`,
  toast: `${UNIT}-notification`,
  link: `${UNIT}-link-popup`,
  backdrop: `${UNIT}-link-backdrop`,
  cancel: `${UNIT}-link-decline`,
  accept: `${UNIT}-link-action`,
  replace: `${UNIT}-replace-popup`,
  keep: `${UNIT}-replace-decline`,
  confirm: `${UNIT}-replace-action`,
};
