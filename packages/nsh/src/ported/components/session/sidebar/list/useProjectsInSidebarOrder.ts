import { useMemo, useRef } from "react";

import type { ProjectEntry } from "@/lib/api/types";
import { normalizePath } from "@/lib/pathNormalization";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { createSessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import { orderByProjectRank, rankByLatestActivity, sortProjectsByOrder } from "@/components/session/sidebar/list/projectSort";
import { useNativeSidebarLists } from "../nativeSidebarLists";
import { partitionSidebarSessions } from "./sessionCollection";

const NO_PROJECTS: ProjectEntry[] = [];
const NO_IDS: string[] = [];

export const useProjectsInSidebarOrder = <T extends { id: string }>(
  items: readonly T[],
  enabled = true,
): readonly T[] => {
  const projects = useProjectsStore((state) => (enabled ? state.projects : NO_PROJECTS));
  const manualOrder = useProjectsStore((state) => (enabled ? state.manualProjectOrder : NO_IDS));
  const order = useSessionDisplayStore((state) => state.projectSortOrder);
  const recent = enabled && order === "recent";
  const lists = useNativeSidebarLists(recent);

  const orderKey = useMemo(() => {
    const sorted = sortProjectsByOrder(projects, order, manualOrder);
    const ranked = recent
      ? rankByLatestActivity(sorted, order, (project) => project.id, createSessionOwnershipIndex(
        partitionSidebarSessions(lists.sessions, false).projectSessions,
        sorted.flatMap((project) => {
          const normalizedPath = normalizePath(project.path);
          return normalizedPath ? [{ id: project.id, normalizedPath }] : [];
        }),
        new Map(lists.worktreesByProject),
        false,
      ).sessionsByProject)
      : sorted;
    return ranked.map((project) => project.id).join("\n");
  }, [lists, manualOrder, order, projects, recent]);
  const rankById = useMemo(
    () => new Map(orderKey.split("\n").map((id, index) => [id, index])),
    [orderKey],
  );
  const ordered = useMemo(
    () => (enabled ? orderByProjectRank(items, rankById) : null),
    [enabled, items, rankById],
  );

  const shownRef = useRef<{ items: readonly T[]; ordered: readonly T[] } | null>(null);
  if (ordered) {
    shownRef.current = { items, ordered };
    return ordered;
  }
  return shownRef.current?.items === items ? shownRef.current.ordered : items;
};
