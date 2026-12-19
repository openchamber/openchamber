import type { SessionRowOrderEntry } from "@/components/session/sidebar/sessions/sessionRowOrder";
import { collectNodeDescendantIds } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import type { SessionNode } from "@/components/session/sidebar/types";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";

type RowPress = { ctrlKey: boolean; shiftKey: boolean; altKey: boolean };

type SessionRowInteractionsInput = {
  node: SessionNode;
  sessionDirectory: string | null;
  sessionTitle: string;
  sessionRowKey: string;
  selectionScopeKey: string | null;
  needsAttention: boolean;
  getRowOrder: () => { entries: readonly SessionRowOrderEntry[]; descendantIds: readonly string[] };
  toggleSessionRead: (id: string, needsAttention: boolean) => void;
  openSessionInSidePanel: (id: string, directory: string, title: string) => void;
};

export function useSessionRowInteractions(input: SessionRowInteractionsInput) {
  const { node, sessionDirectory, sessionTitle, sessionRowKey, selectionScopeKey } = input;
  const id = node.session.id;
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const isRowSelected = useSessionMultiSelectStore((state) => state.selectedIds.has(id));

  const handleRowSelect = (openSession: (sessionId: string, directory: string | null) => void, press: RowPress) => {
    if (press.ctrlKey && !selectionModeEnabled) return;
    if (selectionModeEnabled) {
      const store = useSessionMultiSelectStore.getState();
      const descendants = collectNodeDescendantIds(node);
      if (press.shiftKey) {
        const order = input.getRowOrder();
        store.setRange(store.anchorRowKey, sessionRowKey, order.entries, order.descendantIds, selectionScopeKey, new Map([[id, descendants]]));
        return;
      }
      store.toggleSelected(id, selectionScopeKey, descendants, sessionRowKey);
      return;
    }
    if (press.shiftKey && sessionDirectory) {
      input.openSessionInSidePanel(id, sessionDirectory, sessionTitle);
      return;
    }
    if (press.altKey) {
      input.toggleSessionRead(id, input.needsAttention);
      return;
    }
    openSession(id, sessionDirectory);
  };

  return { isRowSelected, selectionModeEnabled, handleRowSelect };
}
