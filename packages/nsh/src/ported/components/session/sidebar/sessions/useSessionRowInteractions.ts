import { useState } from "react";

import type { SessionRowOrderEntry } from "@/components/session/sidebar/sessions/sessionRowOrder";
import type { SessionNode } from "@/components/session/sidebar/types";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";

type RowEvent = {
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  fromRowBackground?: boolean;
  preventDefault?: () => void;
  stopPropagation?: () => void;
};

type PointerEvent = {
  button?: number;
  pointerType?: "mouse" | "touch" | "pen";
};

type PrefetchTarget = { id: string; directory: string };

type SessionRowInteractionsInput = {
  node: SessionNode;
  sessionDirectory: string | null;
  sessionTitle: string;
  sessionRowKey: string;
  selectionScopeKey: string | null;
  archivedBucket: boolean;
  isActive: boolean;
  isVSCode: boolean;
  mobileVariant: boolean;
  needsAttention: boolean;
  handleSessionSelect: (sessionId: string, sessionDirectory: string | null) => void;
  getRowOrder?: () => { entries: readonly SessionRowOrderEntry[]; descendantIds: readonly string[] };
  getVisibleSessionIds?: () => readonly string[];
  holdRowPosition?: () => void;
  toggleSessionRead?: (id: string, needsAttention: boolean) => void;
  openSessionInSidePanel?: (id: string, directory: string, title: string) => void;
  isRenderable?: (id: string, directory: string) => boolean;
  prefetchSessionMessages?: (target: { directory: string; sessionID: string }, options: { opening: true }) => Promise<void>;
  hoverPrefetch?: { schedule: (target: PrefetchTarget) => void; cancel: (target: PrefetchTarget) => void };
};

function descendantIds(node: SessionNode): string[] {
  const ids: string[] = [];
  const visit = (parent: SessionNode) => {
    for (const child of parent.children) {
      ids.push(child.session.id);
      visit(child);
    }
  };
  visit(node);
  return ids;
}

export function useSessionRowInteractions(input: SessionRowInteractionsInput) {
  const { node, sessionDirectory, sessionTitle, sessionRowKey, selectionScopeKey, archivedBucket } = input;
  const id = node.session.id;
  const [isTouchPressed, setIsTouchPressed] = useState(false);
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const isRowSelected = useSessionMultiSelectStore((state) => state.selectedIds.has(id));

  const handleRowSelect = (event?: RowEvent) => {
    if (event?.ctrlKey && !selectionModeEnabled) return;
    if (selectionModeEnabled) {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      const store = useSessionMultiSelectStore.getState();
      const descendants = descendantIds(node);
      if (event?.shiftKey) {
        const order = input.getRowOrder?.();
        const entries = order?.entries ?? input.getVisibleSessionIds?.().map((rowId) => ({
          id: rowId, rowKey: rowId, scopeKey: selectionScopeKey, archived: archivedBucket,
        })) ?? [];
        store.setRange(order ? store.anchorRowKey : store.anchorId, sessionRowKey, entries, order?.descendantIds ?? [], selectionScopeKey, new Map([[id, descendants]]));
        return;
      }
      store.toggleSelected(id, selectionScopeKey, descendants, sessionRowKey);
      return;
    }
    if (event?.shiftKey && !input.isVSCode && sessionDirectory) {
      input.openSessionInSidePanel?.(id, sessionDirectory, sessionTitle);
      return;
    }
    if (event?.altKey) {
      input.toggleSessionRead?.(id, input.needsAttention);
      return;
    }
    if (event) input.holdRowPosition?.();
    input.handleSessionSelect(id, sessionDirectory);
  };

  const handleRowBackgroundClick = (event: RowEvent) => {
    if (event.fromRowBackground && !event.defaultPrevented) handleRowSelect(event);
  };
  const handleRowMouseDown = (event: PointerEvent & RowEvent) => {
    if (event.button === 0 && event.shiftKey && !selectionModeEnabled) event.preventDefault?.();
  };
  const handleRowPointerDown = (event: PointerEvent) => {
    if (input.mobileVariant && event.pointerType === "touch") setIsTouchPressed(true);
    if (event.button !== 0 || input.isActive || selectionModeEnabled || input.isVSCode || !sessionDirectory) return;
    if (input.isRenderable?.(id, sessionDirectory)) return;
    void input.prefetchSessionMessages?.({ directory: sessionDirectory, sessionID: id }, { opening: true }).catch(() => undefined);
  };
  const target = !input.isActive && !selectionModeEnabled && sessionDirectory ? { id, directory: sessionDirectory } : null;
  const handleRowFocus = () => {
    if (target) input.hoverPrefetch?.schedule(target);
  };
  const handleRowPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === "mouse") handleRowFocus();
  };
  const handleRowHoverEnd = () => {
    if (target) input.hoverPrefetch?.cancel(target);
  };
  const handleRowPointerEnd = (event: PointerEvent) => {
    if (input.mobileVariant && event.pointerType === "touch") setIsTouchPressed(false);
  };

  return {
    isRowSelected, selectionModeEnabled, isTouchPressed, handleRowSelect, handleRowBackgroundClick,
    handleRowMouseDown, handleRowPointerDown, handleRowPointerEnter, handleRowFocus, handleRowHoverEnd, handleRowPointerEnd,
  };
}
