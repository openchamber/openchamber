import React from "react";
import type { ViewRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { useRightSlotStore } from "@/components/layout/rightSlot";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import type { useChatSurfaceMode } from "@/components/chat/useChatSurfaceMode";
// The visibility hook measures the chat area's DOM node and is hand work too: its port lives
// beside this one, under the same path as in packages/ui.
import { useWorkStatusVisibility } from "../work-status/useWorkStatusVisibility";

type NewSessionDraft = {
  open?: boolean;
  target?: string;
  bootstrapPendingDirectory?: string | null;
  directoryOverride?: string | null;
};

/**
 * Where the work status panel goes for a chat column, as React decides it. The column root is an
 * NSH view: `attachColumnRoot` is its `ref`, and hands the view to the visibility hook's row ref,
 * which measures the chat area's width.
 */
export const useWorkStatusPlacement = ({
  pinned,
  isMobile,
  isVSCode,
  chatSurfaceMode,
  draftOpen,
  newSessionDraft,
  effectiveSessionDirectory,
  columnRootRef,
}: {
  pinned: boolean;
  isMobile: boolean;
  isVSCode: boolean;
  chatSurfaceMode: ReturnType<typeof useChatSurfaceMode>;
  draftOpen: boolean;
  newSessionDraft: NewSessionDraft | undefined;
  effectiveSessionDirectory: string | undefined;
  columnRootRef: React.MutableRefObject<ViewRef | null>;
}) => {
  const isManagedChatContext = draftOpen
    ? newSessionDraft?.target === "chat"
    : isChatDirectoryPath(effectiveSessionDirectory);
  const workStatusDirectory = draftOpen
    ? (isManagedChatContext ? null : newSessionDraft?.bootstrapPendingDirectory ?? newSessionDraft?.directoryOverride ?? effectiveSessionDirectory)
    : effectiveSessionDirectory;
  const {
    rowRef: workStatusRowRef,
    visible: workStatusVisible,
    fits: workStatusFits,
    roomy: workStatusRoomy,
    roomyBesidePanel: workStatusRoomyBesidePanel,
  } = useWorkStatusVisibility({
    isMobile,
    isVSCode,
  });
  const attachColumnRoot = React.useCallback((node: ViewRef | null) => {
    columnRootRef.current = node;
    workStatusRowRef(node);
  }, [columnRootRef, workStatusRowRef]);
  const workStatusPanelMountable = !isMobile
    && !pinned
    && chatSurfaceMode !== "mini-chat";
  const showWorkStatusPanel = workStatusPanelMountable && workStatusVisible;
  const workStatusHost = useRightSlotStore((state) => state.workStatusHost);

  const workStatusPanelEnabled = useUIStore((state) => state.workStatusPanelEnabled);
  const workStatusOverlayOpen = useUIStore((state) => state.workStatusOverlayOpen);
  const setWorkStatusPanelFits = useUIStore((state) => state.setWorkStatusPanelFits);
  const workStatusOverlayMountable = workStatusPanelMountable
    && workStatusPanelEnabled
    && !workStatusFits;
  const workStatusReserved = workStatusPanelMountable && workStatusPanelEnabled && workStatusRoomy;
  const showWorkStatusOverlay = workStatusOverlayMountable && workStatusOverlayOpen;

  React.useEffect(() => {
    if (pinned) return;
    setWorkStatusPanelFits(workStatusPanelMountable && workStatusFits);
    return () => setWorkStatusPanelFits(false);
  }, [pinned, setWorkStatusPanelFits, workStatusFits, workStatusPanelMountable]);

  const setWorkStatusPanelVisible = useUIStore((state) => state.setWorkStatusPanelVisible);
  React.useEffect(() => {
    if (pinned) return;
    setWorkStatusPanelVisible(showWorkStatusPanel);
    return () => setWorkStatusPanelVisible(false);
  }, [pinned, setWorkStatusPanelVisible, showWorkStatusPanel]);

  return {
    attachColumnRoot,
    isManagedChatContext,
    workStatusDirectory,
    workStatusPanelMountable,
    showWorkStatusPanel,
    workStatusHost,
    workStatusOverlayMountable,
    showWorkStatusOverlay,
    workStatusReserved,
    workStatusRoomyBesidePanel,
  };
};
