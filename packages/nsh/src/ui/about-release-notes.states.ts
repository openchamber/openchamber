import type { ReleaseNotesRelease } from "@/components/update/releaseNotes";

const release = (version: string, date: string, bullets: readonly string[]): ReleaseNotesRelease => ({
  version,
  date,
  title: null,
  intro: null,
  groups: [{ key: "improvements", bullets: [...bullets] }],
});

export type AboutReleaseNotesState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  version: string;
  since: string | null;
  owner: "installed" | "app" | "server";
  releases: readonly ReleaseNotesRelease[] | null;
};

const CURRENT = [release("2.9.0", "2026-11-28", ["The sidebar remembers which projects you folded.", "Settings search finds machine names."])];
const RANGE = [
  release("2.9.0", "2026-11-28", ["The sidebar remembers which projects you folded."]),
  release("2.8.2", "2026-11-14", ["Fixed a crash when a session had no title."]),
];
const CANARIES = [
  release("2.9.1-canary.20261201.2", "2026-12-01", ["Faster startup on large projects."]),
  release("2.9.1-canary.20261201.1", "2026-12-01", ["The composer keeps your draft across reloads."]),
];

const state = (id: string, extra: Partial<AboutReleaseNotesState> = {}): AboutReleaseNotesState => ({
  id, width: 560, direction: "ltr", version: "2.9.0", since: null, owner: "installed", releases: CURRENT, ...extra,
});

export const aboutReleaseNotesStates: readonly AboutReleaseNotesState[] = [
  state("about-release-notes-base"),
  state("about-release-notes-since", { since: "2.8.1", releases: RANGE, version: "2.9.0-r" }),
  state("about-release-notes-canary", { since: "2.9.0", releases: CANARIES, owner: "app", version: "2.9.1-canary.20261201.2" }),
  state("about-release-notes-server", { owner: "server", version: "2.9.0-s" }),
  state("about-release-notes-none", { releases: null, version: "0.0.0" }),
  state("about-release-notes-narrow", { width: 260, version: "2.9.0-n" }),
  state("about-release-notes-rtl", { direction: "rtl", version: "2.9.0-rtl" }),
];

export const describeVersion = (version: string) => `v${version}`;
