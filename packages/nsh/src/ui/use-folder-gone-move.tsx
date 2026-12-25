import { signal } from "nsh";
import type { JSX } from "nsh";

import type { Session } from "@/lib/opencode/model";
import type { SessionTreeMoveIntent } from "@/lib/worktrees/sessionWorktreeMove";

import { t } from "../lib/i18n";
import { MoveSessionDialog } from "./move-session-dialog";
import type { MoveSessionDialogProps } from "./move-session-dialog";

type ProjectMove = Omit<Extract<SessionTreeMoveIntent, { kind: "project" }>, "messages">;

export type FolderGoneMoveHost = {
  nodeId?: string | null;
  machineCheckout?: string | null;
  movePending?: boolean;
  activeSession?: () => { sessionId: string | null; directory: string };
  readSession?: (id: string) => Session | undefined;
  moveDescendants?: (root: Session) => Session[];
  requestProjectMove?: (move: ProjectMove) => void;
  dialogProps?: Omit<MoveSessionDialogProps, "open" | "onOpenChange" | "sessionId" | "sourceDirectory">;
};

export function useFolderGoneMove(sessionId: string | null, directory: string, host: FolderGoneMoveHost = {}) {
  const moving = signal<{ sessionId: string; directory: string } | null>(null);
  const current = () => host.activeSession?.() ?? { sessionId, directory };
  const machine = () => host.nodeId === undefined ? current().directory.startsWith("/nodes/") : host.nodeId !== null;
  const directMove = () => {
    const source = current();
    const checkout = host.machineCheckout;
    if (!machine() || !checkout || !source.sessionId || host.movePending) return;
    const root = host.readSession?.(source.sessionId);
    if (!root) return;
    const descendants = host.moveDescendants?.(root);
    if (!descendants) return;
    host.requestProjectMove?.({
      kind: "project",
      root,
      descendants,
      sourceDirectory: source.directory,
      projectDirectory: checkout,
    });
  };
  const openDialog = () => {
    const { sessionId: id, directory: from } = current();
    if (id && !machine() && !host.movePending) moving.set({ sessionId: id, directory: from });
  };
  return {
    get run(): (() => void) | null {
      if (!current().sessionId) return null;
      if (!machine()) return openDialog;
      return host.machineCheckout ? directMove : null;
    },
    get moving(): boolean {
      return host.movePending ?? false;
    },
    get label(): string {
      return machine() ? t("chat.folderMissing.moveToCheckout") : t("chat.folderMissing.action");
    },
    get dialog(): JSX.Element {
      const source = moving();
      if (!source) return null;
      return (
        <MoveSessionDialog
          {...host.dialogProps}
          open
          onOpenChange={(open: boolean) => { if (!open) moving.set(null); }}
          sessionId={source.sessionId}
          sourceDirectory={source.directory}
        />
      );
    },
  };
}
