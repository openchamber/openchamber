import type { SpaceAction } from "@/lib/spaces/spaces-store";

export type SpaceActionsEntry = {
  state: "running" | "exited" | "missing";
  damage: "gatekeeper_gone" | null;
  setupRunning?: boolean;
};

export type SpaceActionsState = {
  id: string;
  kind: "items" | "menu";
  width: number;
  direction: "ltr" | "rtl";
  name: string;
  entry: SpaceActionsEntry;
  busy?: boolean;
  omit?: readonly ("apply" | SpaceAction)[];
};

export const SPACE_ITEM_CLASS = "flex flex-row items-center gap-2 rounded-md px-2 py-1 text-[13.5px] leading-[20px] hover:bg-interactive-hover";

export const SPACE_TRIGGER_CLASS = "inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground";

export type SpaceActionsMenuOf = { actions: SpaceAction[]; applicable: boolean };

export const spaceMenuOf = (entry: SpaceActionsEntry): SpaceActionsMenuOf => {
  if (entry.state === "missing") return { actions: ["remove"], applicable: false };
  const gone = entry.damage === "gatekeeper_gone";
  if (entry.state === "exited") return { actions: gone ? ["remove"] : ["start", "remove"], applicable: !gone };
  return { actions: gone ? ["stop", "remove"] : ["restart_opencode", "restart", "stop", "remove"], applicable: true };
};

export const spaceActionsStates: readonly SpaceActionsState[] = [
  { id: "space-actions-running", kind: "items", width: 280, direction: "ltr", name: "fix-composer", entry: { state: "running", damage: null } },
  { id: "space-actions-busy", kind: "items", width: 280, direction: "ltr", name: "fix-composer", entry: { state: "running", damage: null }, busy: true },
  { id: "space-actions-exited", kind: "items", width: 280, direction: "ltr", name: "release-notes", entry: { state: "exited", damage: null } },
  { id: "space-actions-gone", kind: "items", width: 280, direction: "ltr", name: "old-space", entry: { state: "running", damage: "gatekeeper_gone" } },
  { id: "space-actions-missing", kind: "items", width: 280, direction: "ltr", name: "deleted-space", entry: { state: "missing", damage: null } },
  { id: "space-actions-omit", kind: "items", width: 280, direction: "ltr", name: "fix-composer", entry: { state: "running", damage: null }, omit: ["apply", "remove"] },
  { id: "space-actions-menu", kind: "menu", width: 280, direction: "ltr", name: "fix-composer", entry: { state: "running", damage: null } },
  { id: "space-actions-rtl", kind: "items", width: 280, direction: "rtl", name: "fix-composer", entry: { state: "exited", damage: null } },
];
