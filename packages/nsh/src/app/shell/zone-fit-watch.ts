import { canZoneExpand, CONTEXT_ZONES, getZoneView } from "@/lib/workspace/zones";
import { useUIStore } from "@/stores/useUIStore";

type SidebarFoldReason = "expanded";

type UIState = ReturnType<typeof useUIStore.getState>;

const anyZoneExpanded = (state: UIState, directoryKey: string): boolean => {
  const panel = state.contextPanelByDirectory[directoryKey];
  if (!panel) return false;
  return CONTEXT_ZONES.some((zone) => getZoneView(panel, zone).expanded && canZoneExpand(panel, state, zone));
};

// React's `zoneFitWatch` for the one fold that belongs to an expanded context zone: expanding a zone
// closes the sidebar once and gives it back when the zone collapses. A fold another zone made, the
// zone-fit displacement and the row-width plan stay out; they decide an opening zone, not an
// expanded one. The fold reason lives in `sidebarFoldedForExpandedZone`, as React keeps it, so a
// reload with an expanded zone restores the folded sidebar and an open by hand keeps the sidebar.
export const watchExpandedZoneSidebar = (directoryKey: string): (() => void) => {
  let folded: SidebarFoldReason | null = null;
  let settingSidebar = false;
  const setFoldReason = (reason: SidebarFoldReason | null) => {
    folded = reason;
    useUIStore.getState().setSidebarFoldedForExpandedZone(reason === "expanded");
  };
  const setSidebar = (open: boolean) => {
    settingSidebar = true;
    useUIStore.getState().setSidebarOpen(open);
    settingSidebar = false;
  };
  const unfoldSidebar = () => {
    setFoldReason(null);
    if (!useUIStore.getState().isSidebarOpen) setSidebar(true);
  };

  const start = useUIStore.getState();
  if (!folded && start.sidebarFoldedForExpandedZone) folded = "expanded";
  let previousExpanded = anyZoneExpanded(start, directoryKey);
  if (folded === "expanded" && !previousExpanded) unfoldSidebar();
  if (!folded && previousExpanded && useUIStore.getState().isSidebarOpen) {
    setFoldReason("expanded");
    setSidebar(false);
  }

  const unsubscribe = useUIStore.subscribe((state, previous) => {
    if (state.isSidebarOpen !== previous.isSidebarOpen && !settingSidebar) setFoldReason(null);
    const expanded = anyZoneExpanded(state, directoryKey);
    const expandedBefore = previousExpanded;
    previousExpanded = expanded;
    if (expanded && !expandedBefore && state.isSidebarOpen) {
      setFoldReason("expanded");
      setSidebar(false);
    } else if (!expanded && expandedBefore && folded === "expanded") {
      unfoldSidebar();
    }
  });
  return unsubscribe;
};
