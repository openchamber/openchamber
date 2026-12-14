import type { DeleteSessionConfirmState } from "@/components/session/sidebar/shell/ConfirmDialogs";
import type { SessionNode } from "@/components/session/sidebar/types";
import {
  collectParentIdDescendantIds,
  collectSessionSubtreeIds,
  resolveSessionSubtreeIds,
  runSessionSubtreeAction,
} from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import { useI18n } from "@/lib/i18n/useI18n";
import { areChildSessionsWindowed } from "@/stores/childSessionsWindow";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useHook } from "../../state/hooks/use-hook";

type Removal = NonNullable<DeleteSessionConfirmState>;

// React's useSessionActions: a row's archive and delete take the row's whole subtree, the
// children it lists plus the descendants the session lineage knows (loaded first when the
// child list is windowed), and run through runSessionSubtreeAction with its toasts and Undo.
export function sidebarSessionActions() {
  const translate = useHook(() => useI18n().t);
  const resolveDescendantIds = (node: SessionNode, hardDelete: boolean): string[] | Promise<string[] | null> => {
    const known = collectParentIdDescendantIds(node);
    return areChildSessionsWindowed()
      ? resolveSessionSubtreeIds(node.session.id, known, hardDelete)
      : collectSessionSubtreeIds(node.session.id, known, hardDelete);
  };
  const onRemoveSession = async ({ session, descendantIds, archivedBucket }: Removal): Promise<void> => {
    await runSessionSubtreeAction(archivedBucket ? "delete" : "archive", session, descendantIds, useSessionUIStore.getState(), translate());
  };
  return { resolveDescendantIds, onRemoveSession };
}
