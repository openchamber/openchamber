import type { SpaceAction, SpaceActionState } from "@/lib/spaces/spaces-store";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";

export type SpaceChatPlaceholderState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  spaceId: string;
  entry: SpaceEntry | null;
  action?: SpaceActionState;
  menu: SpaceAction[];
};

const entry = (spaceId: string, patch: Partial<SpaceEntry>): SpaceEntry => ({
  id: spaceId,
  name: "brave-otter",
  taskTitle: null,
  placeId: "docker-local",
  machine: null,
  projectDirectory: "/home/dev/openchamber",
  directory: `/spaces/${spaceId}`,
  projectFolder: { path: "/home/dev/openchamber", found: true },
  state: "exited",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: { mode: "allowlist", domains: [] },
  grants: [],
  access: "granted",
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: null,
  ...patch,
});

const state = (key: string, spaceId: string, patch: Partial<SpaceEntry> | null, menu: SpaceAction[], extra: Partial<SpaceChatPlaceholderState> = {}): SpaceChatPlaceholderState => ({
  id: `space-chat-placeholder-${key}`,
  width: 420,
  height: 220,
  direction: "ltr",
  spaceId,
  entry: patch ? entry(spaceId, patch) : null,
  menu,
  ...extra,
});

export const spaceChatPlaceholderStates: readonly SpaceChatPlaceholderState[] = [
  state("stopped", "a1b2c3d4e5f6", { state: "exited" }, ["start", "remove"]),
  state("starting", "b1b2c3d4e5f6", { state: "exited" }, ["start", "remove"], { action: { kind: "running", action: "start" } }),
  state("gatekeeper-gone", "c1b2c3d4e5f6", { state: "exited", damage: "gatekeeper_gone" }, ["remove"]),
  state("unreachable", "d1b2c3d4e5f6", { state: "unreachable", failure: { code: "place_unreachable", message: "The machine does not answer." } }, []),
  state("missing", "e1b2c3d4e5f6", { state: "missing" }, ["remove"]),
  state("unknown", "f1b2c3d4e5f6", null, []),
  state("running", "a4b2c3d4e5f6", { state: "running" }, ["restart_opencode", "restart", "setup", "stop", "remove"]),
  state("preparing", "a5b2c3d4e5f6", { state: "preparing" }, []),
  state("failed", "a6b2c3d4e5f6", { state: "failed", failure: { code: "image_pull_failed", message: "The image could not be pulled." } }, []),
  state("start-failed", "a7b2c3d4e5f6", { state: "exited" }, ["start", "remove"], {
    action: { kind: "failed", action: "start", failure: { code: "place_unreachable", message: "The machine does not answer." } },
  }),
  state("narrow", "a2b2c3d4e5f6", { state: "exited" }, ["start", "remove"], { width: 220 }),
  state("rtl", "a3b2c3d4e5f6", { state: "exited" }, ["start", "remove"], { direction: "rtl" }),
];
