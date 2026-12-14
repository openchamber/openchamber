import type { SharedTrustRequest } from "./shared-trust-confirm-dialog";

export const SHARED_TRUST_UNIT = "shared-trust-confirm-dialog";
export const SHARED_TRUST_OPEN = `${SHARED_TRUST_UNIT}-open`;
export const WORKTREE_TITLE = "New Worktree";
export const REQUEST_CONFIRMATION = "Review shared commands";

const base: SharedTrustRequest = {
  sharedPath: ".openchamber/project.json",
  runsIn: "machine",
  dismissChoice: "cancel",
  setupCommands: ["bun install", "bun run prepare"],
  teardownCommands: ["bun run clean", "bun run reset"],
  actions: [
    { id: "build", name: "Build", command: "bun run build" },
    { id: "preview", name: "Preview", command: "bun run preview" },
  ],
};

const empty = { setupCommands: [], teardownCommands: [], actions: [] };

type State = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  request: SharedTrustRequest | null;
  behindWorktreeSheet?: boolean;
};

const frame = { width: 1280, height: 800, locale: "en", direction: "ltr" } as const;

export const sharedTrustConfirmDialogStates: readonly State[] = [
  { ...frame, id: `${SHARED_TRUST_UNIT}-base`, request: base },
  { ...frame, id: `${SHARED_TRUST_UNIT}-closed`, request: null },
  { ...frame, id: `${SHARED_TRUST_UNIT}-empty`, request: { ...base, ...empty, dismissChoice: "skip" } },
  {
    ...frame,
    id: `${SHARED_TRUST_UNIT}-space`,
    request: { ...base, ...empty, runsIn: "space", dismissChoice: "skip", teardownCommands: base.teardownCommands },
  },
  {
    ...frame,
    id: `${SHARED_TRUST_UNIT}-actions`,
    request: { ...base, ...empty, dismissChoice: "skip", actions: base.actions },
  },
  {
    ...frame,
    id: `${SHARED_TRUST_UNIT}-narrow`,
    width: 390,
    request: {
      ...base,
      ...empty,
      setupCommands: ["bun run prepare --workspace ./packages/preview --config ./configs/preview-local.json"],
    },
  },
  {
    ...frame,
    id: `${SHARED_TRUST_UNIT}-rtl`,
    direction: "rtl",
    locale: "ar",
    request: {
      ...base,
      sharedPath: "packages/demo/.openchamber/project.json",
      actions: [{ id: "preview", name: "تشغيل المعاينة المحلية للمشروع", command: "bun run preview" }],
    },
  },
  { ...frame, id: `${SHARED_TRUST_UNIT}-layered`, request: base, behindWorktreeSheet: true },
];

export function sharedTrustState(id: string) {
  return sharedTrustConfirmDialogStates.find((state) => state.id === id) ?? sharedTrustConfirmDialogStates[0];
}
