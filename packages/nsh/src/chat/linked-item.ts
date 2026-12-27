import type { Accessor } from "nsh";

import { trackerTargetOfUrl, useOpenTrackerItem, type TrackerItemEvent } from "@/components/sourceBoard/openTrackerItem";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSourceBoardStore } from "@/stores/useSourceBoardStore";
import { isTrackerConnected, useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useHook } from "../state/hooks/use-hook";
import { useMobileAppActions } from "../ui/mobile-app-scope";

export function createLinkedItems(directory: Accessor<string | null>) {
  const mobileActions = useMobileAppActions();
  const hooked = useHook(() => ({ urls: useRepositoryUrlMatcher(), trackerUrls: useTrackerUrlMatcher(), openTrackerItem: useOpenTrackerItem() }));

  const openOnPhoneBoard = (url: string): boolean => {
    const mobile = mobileActions();
    const target = mobile && trackerTargetOfUrl(url, hooked().urls, hooked().trackerUrls);
    if (!target) return false;
    const board = useSourceBoardStore.getState();
    if (target.source === "tracker") {
      if (!isTrackerConnected(useTrackerAuthStore.getState().entries[target.provider])) return false;
      board.focusTrackerItem(target.provider, target.identifier, target.instance, url);
    } else {
      const project = resolveProjectForSessionDirectory(useProjectsStore.getState().projects, useSessionUIStore.getState().availableWorktreesByProject, directory());
      if (!project) return false;
      board.focusRepositoryItem(project.id, target.kind, url);
    }
    mobile.openSourceBoard();
    return true;
  };

  const open = (url: string, event: TrackerItemEvent) => {
    if (!openOnPhoneBoard(url)) hooked().openTrackerItem(url, directory(), event);
  };
  return { urls: () => hooked().urls, trackerUrls: () => hooked().trackerUrls, open };
}
