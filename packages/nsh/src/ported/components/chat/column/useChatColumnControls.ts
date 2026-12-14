import React from "react";
import type { InputRef, ViewRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { useChatColumnActions, type ChatColumnActions } from "@/components/chat/chatColumnSession";
import type { PinnedSelection } from "@/components/chat/column/useChatColumnSelection";

/**
 * A pinned column keeps its own timeline dialog and session selection, and focuses its own
 * composer; the main column inherits the app's actions. React finds the pinned column's
 * composer by querying the column root for the editor's DOM node. NSH has no query, so the
 * column's composer hands its input to `composerInputRef` (its `ref`), and `focusInput`
 * focuses that; with no composer mounted it does nothing, as React's optional chain does.
 */
export const useChatColumnControls = ({
  pinned,
  setPinnedSelection,
}: {
  pinned: boolean;
  setPinnedSelection: (selection: PinnedSelection) => void;
}) => {
  const globalTimelineDialogOpen = useUIStore((s) => s.isTimelineDialogOpen);
  const setGlobalTimelineDialogOpen = useUIStore((s) => s.setTimelineDialogOpen);
  const [pinnedTimelineDialogOpen, setPinnedTimelineDialogOpen] = React.useState(false);
  const isTimelineDialogOpen = pinned ? pinnedTimelineDialogOpen : globalTimelineDialogOpen;
  const setTimelineDialogOpen = pinned ? setPinnedTimelineDialogOpen : setGlobalTimelineDialogOpen;
  const columnRootRef = React.useRef<ViewRef | null>(null);
  const composerInputRef = React.useRef<InputRef | null>(null);
  const pinnedColumnActions = React.useMemo<ChatColumnActions | null>(() => (pinned ? {
    pinned: true,
    openSession: (sessionId, directory) => setPinnedSelection({ sessionId, directory }),
    openTimelineDialog: () => setPinnedTimelineDialogOpen(true),
    focusInput: () => composerInputRef.current?.focus(),
  } : null), [pinned, setPinnedSelection]);
  const inheritedColumnActions = useChatColumnActions();
  const columnActions = pinnedColumnActions ?? inheritedColumnActions;

  return { columnRootRef, composerInputRef, columnActions, isTimelineDialogOpen, setTimelineDialogOpen };
};
