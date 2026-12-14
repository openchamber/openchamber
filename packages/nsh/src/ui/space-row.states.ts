import type { SpaceEntry } from "@/lib/spaces/spaces-api";

const entry = (id: string, extra: Partial<SpaceEntry> = {}): SpaceEntry => ({
  id,
  name: "Port the sidebar",
  taskTitle: null,
  placeId: "local",
  machine: null,
  projectDirectory: "/workspace/openchamber",
  directory: "/workspace/openchamber",
  projectFolder: { path: "/workspace/openchamber", found: true },
  state: "running",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: { mode: "allowlist", domains: ["github.com"] },
  grants: [],
  access: "granted",
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: null,
  ...extra,
});

export type SpaceRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  entry: SpaceEntry;
  actions: "menu" | "sheet";
  showFolder: boolean;
};

const state = (id: string, extra: Partial<SpaceRowState> = {}): SpaceRowState => ({
  id, width: 420, direction: "ltr", entry: entry("0123456789ab"), actions: "menu", showFolder: false, ...extra,
});

export const spaceRowStates: readonly SpaceRowState[] = [
  state("space-row-base"),
  state("space-row-stopped-open", { entry: entry("0123456789ac", { state: "exited", network: { mode: "open", domains: [] } }) }),
  state("space-row-failed-unknown", { entry: entry("0123456789ad", { state: "failed", network: null }) }),
  state("space-row-folder", { showFolder: true, entry: entry("0123456789ae", { projectFolder: { path: "/workspace/openchamber/packages/nsh", found: false } }) }),
  state("space-row-sheet", { actions: "sheet", entry: entry("0123456789af") }),
  state("space-row-long", { entry: entry("0123456789b0", { name: "Port every sidebar row and its menus to the native shell, then prove them" }) }),
  state("space-row-narrow", { width: 200, entry: entry("0123456789b1") }),
  state("space-row-rtl", { direction: "rtl", entry: entry("0123456789b2", { name: "نقل الشريط الجانبي" }) }),
];
