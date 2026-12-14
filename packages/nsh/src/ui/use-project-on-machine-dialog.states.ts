import type { CarryCandidate, matchProjectOnMachine } from "@/lib/locations/machine-work-api";
import type { NodeMark } from "@/lib/locations/nodes-store";

type ProjectMatch = Awaited<ReturnType<typeof matchProjectOnMachine>>;

export type UseProjectOnMachineDialogState = {
  id: string;
  direction: "ltr" | "rtl";
  machineId: string | null;
  filesAllowed: boolean;
  match: ProjectMatch | "pending" | "failed";
  files: CarryCandidate[];
  truncated?: boolean;
};

export const USE_PROJECT_DIRECTORY = "/projects/test";
export const USE_PROJECT_LABEL = "test";
export const USE_PROJECT_FRAME = { width: 640, height: 600 };
export const USE_PROJECT_STATE_PARAM = "state";

const WORKSHOP = "0123456789ab";
const LAPTOP = "ba9876543210";
const IDENTITY = "example.invalid/owner/test";
const REMOTE = "/home/me/test";

const mark = (id: string, name: string, reach: NodeMark["reach"]): NodeMark => ({
  id,
  name,
  serverId: null,
  state: "complete",
  conflicts: 0,
  reach,
  route: "direct",
  slots: null,
  projects: [],
});

export const USE_PROJECT_MACHINES: NodeMark[] = [mark(LAPTOP, "Laptop", "unreachable"), mark(WORKSHOP, "Workshop", "online")];

const FILES: CarryCandidate[] = [
  { path: ".env", size: 4, suggested: true },
  { path: "notes/local-setup-with-a-long-name-that-truncates.md", size: 5120, suggested: false },
];

const fresh: ProjectMatch = { identity: IDENTITY, checkouts: [], routeIsSecure: true, kept: false };
const existing: ProjectMatch = { identity: IDENTITY, checkouts: [{ directory: REMOTE, name: "test" }], routeIsSecure: true, kept: false };

const state = (id: string, match: UseProjectOnMachineDialogState["match"], options: Partial<UseProjectOnMachineDialogState> = {}): UseProjectOnMachineDialogState => ({
  id,
  direction: "ltr",
  machineId: WORKSHOP,
  filesAllowed: true,
  match,
  files: FILES,
  ...options,
});

const COPY = state("use-project-on-machine-dialog-copy", fresh);

export const useProjectOnMachineDialogStates: readonly UseProjectOnMachineDialogState[] = [
  COPY,
  state("use-project-on-machine-dialog-picker", fresh, { machineId: null }),
  state("use-project-on-machine-dialog-loading", "pending"),
  state("use-project-on-machine-dialog-failed", "failed"),
  state("use-project-on-machine-dialog-existing", existing),
  state("use-project-on-machine-dialog-kept", { ...existing, kept: true }),
  state("use-project-on-machine-dialog-insecure", { ...fresh, routeIsSecure: false }),
  state("use-project-on-machine-dialog-key-changed", { ...fresh, fileSealError: "machine_key_changed" }),
  state("use-project-on-machine-dialog-blocked", fresh, { filesAllowed: false }),
  state("use-project-on-machine-dialog-no-files", fresh, { files: [], truncated: true }),
  state("use-project-on-machine-dialog-rtl", existing, { direction: "rtl" }),
];

export const projectOnMachineState = (id: string | null | undefined): UseProjectOnMachineDialogState =>
  useProjectOnMachineDialogStates.find((entry) => entry.id === id) ?? COPY;

const NOTHING_KEPT: string[] = [];

export const projectSent = (machineId: string, written: number) => ({
  identity: IDENTITY,
  key: `/nodes/${machineId}${REMOTE}`,
  directory: REMOTE,
  cloned: written > 0,
  written,
  kept: NOTHING_KEPT,
});
