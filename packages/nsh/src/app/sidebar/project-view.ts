import { signal, type Accessor } from "nsh";
import { z } from "zod";

import { machineSidebarsOf } from "@/components/session/sidebar/list/machineProjects";
import { PROJECTS_CAPTION_COLLAPSE_KEY, SIDEBAR_ACTIVITY_KEYS, sidebarSectionActivityKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { isSplitByComputer, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { memo } from "../../state/bind";
import { projectFolds, type FoldableProject } from "./project-folds";

const GROUP_COLLAPSE_STORAGE_KEY = "oc.sessions.groupCollapse";
const ACTIVITY_COLLAPSE_STORAGE_KEY = "oc.sessions.activityCollapse";
const WORK_EXPAND_STORAGE_KEY = "oc.sessions.workExpand";
export const SESSION_EXPANDED_STORAGE_KEY = "oc.sessions.expandedParents.v3";

type WorkExpansion = { expandedByDefault: boolean; toggled: ReadonlySet<string> };
type SetUpdate = Set<string> | ((current: Set<string>) => Set<string>);

export const isWorkExpanded = (expansion: WorkExpansion, key: string): boolean => (
  expansion.expandedByDefault !== expansion.toggled.has(key)
);

const stringsSchema = z.array(z.string());
const workExpansionSchema = z.object({ expandedByDefault: z.boolean(), toggled: z.array(z.string()) });

const readJson = <T>(key: string, schema: z.ZodType<T>): T | null => {
  try {
    const raw = getDeferredSafeStorage().getItem(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: readonly string[] | z.infer<typeof workExpansionSchema>): void => {
  try {
    getDeferredSafeStorage().setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
};
const readSet = (key: string): Set<string> => new Set(readJson(key, stringsSchema) ?? []);
const toggled = (current: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

const sectionZoneKeys = (): string[] => {
  const display = useSessionDisplayStore.getState();
  const own = display.sections.flatMap((entry) => (
    entry.kind === "custom" && entry.grouping === "time" ? [sidebarSectionActivityKey(entry.id)] : []
  ));
  const machines = !isSplitByComputer(display) ? [] : machineSidebarsOf(useNodesStore.getState().nodes).flatMap(({ nodeId, sections }) => (
    sections.flatMap((entry) => ((entry.kind === "custom" ? entry.grouping === "time" : entry.id === "pinned" || entry.id === "work")
      ? [sidebarSectionActivityKey(`${nodeId}/${entry.id}`)] : []))
  ));
  return [...own, ...machines];
};

export function sidebarProjectView(projects: Accessor<readonly FoldableProject[]>) {
  const folds = projectFolds(projects);
  const collapsedGroups = signal<Set<string>>(readSet(GROUP_COLLAPSE_STORAGE_KEY));
  const collapsedActivities = signal<Set<string>>(readSet(ACTIVITY_COLLAPSE_STORAGE_KEY));
  const stored = readJson(WORK_EXPAND_STORAGE_KEY, workExpansionSchema);
  const workExpansion = signal<WorkExpansion>(stored ? { expandedByDefault: stored.expandedByDefault, toggled: new Set(stored.toggled) } : { expandedByDefault: false, toggled: new Set() });
  const expandedParents = signal<Set<string>>(readSet(SESSION_EXPANDED_STORAGE_KEY));

  const setGroups = (next: Set<string>) => {
    collapsedGroups.set(next);
    write(GROUP_COLLAPSE_STORAGE_KEY, [...next]);
  };
  const setActivities = (update: SetUpdate) => {
    const next = update instanceof Set ? update : update(collapsedActivities());
    collapsedActivities.set(next);
    write(ACTIVITY_COLLAPSE_STORAGE_KEY, [...next]);
  };
  const setWork = (next: WorkExpansion) => {
    workExpansion.set(next);
    write(WORK_EXPAND_STORAGE_KEY, { expandedByDefault: next.expandedByDefault, toggled: [...next.toggled] });
  };

  const state = memo(() => ({
    collapsedProjects: folds.folded(),
    collapsedGroups: collapsedGroups(),
    collapsedActivities: collapsedActivities(),
    workExpansion: workExpansion(),
  }));
  const actions = {
    toggleProject: folds.toggle,
    toggleGroup: (key: string) => setGroups(toggled(collapsedGroups(), key)),
    toggleWork: (key: string) => setWork({ expandedByDefault: workExpansion().expandedByDefault, toggled: toggled(workExpansion().toggled, key) }),
    setCollapsedActivities: setActivities,
    collapseAll: () => {
      setGroups(new Set());
      setWork({ expandedByDefault: false, toggled: new Set() });
      setActivities((current) => new Set([...current, ...SIDEBAR_ACTIVITY_KEYS, ...sectionZoneKeys()]));
      folds.setAll(true);
    },
    expandAll: () => {
      setGroups(new Set());
      setWork({ expandedByDefault: true, toggled: new Set() });
      setActivities((current) => new Set([...current].filter((key) => !SIDEBAR_ACTIVITY_KEYS.some((activity) => activity === key)
        && !key.startsWith("section:") && !key.startsWith("computer:") && key !== PROJECTS_CAPTION_COLLAPSE_KEY)));
      folds.setAll(false);
    },
  };
  const toggleParent = (key: string) => {
    const next = toggled(expandedParents(), key);
    expandedParents.set(next);
    write(SESSION_EXPANDED_STORAGE_KEY, [...next]);
  };
  return { state, actions, expandedParents, toggleParent };
}

export const expandedSessionIds = (keys: ReadonlySet<string>): string[] => [...new Set([...keys].flatMap((key) => {
  const [, , ...rest] = key.split(":");
  const id = rest.join(":");
  return id && !id.startsWith("run:") ? [id] : [];
}))];
