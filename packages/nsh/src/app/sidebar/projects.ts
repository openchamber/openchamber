import type { Accessor } from "nsh";

import { useMachineProjects } from "@/components/session/sidebar/list/useMachineProjects";
import type { ProjectEntry } from "@/lib/api/types";
import { normalizePath } from "@/lib/pathNormalization";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { shallow } from "../../state/zustand-shallow";
import type { SidebarProject } from "./collection";

const sidebarProject = (project: ProjectEntry): SidebarProject | null => {
  const normalizedPath = normalizePath(project.path);
  if (!normalizedPath) return null;
  return {
    id: project.id,
    path: project.path,
    label: project.label,
    normalizedPath,
    icon: project.icon ?? undefined,
    color: project.color ?? undefined,
    iconImage: project.iconImage ?? undefined,
    iconBackground: project.iconBackground ?? undefined,
  };
};

export type SidebarProjects = {
  registered: Accessor<SidebarProject[]>;
  all: Accessor<SidebarProject[]>;
};

export function sidebarProjects(): SidebarProjects {
  const stored = select(useProjectsStore, (state) => state.projects);
  const items = memo(() => stored().flatMap((project) => sidebarProject(project) ?? []), shallow);
  const ordered = useHook(() => useProjectsInSidebarOrder(items(), true));
  const registered = memo(() => [...ordered()], shallow);
  const onMachines = useHook(() => useMachineProjects(items()));
  const all = memo(() => [...registered(), ...onMachines()], shallow);
  return { registered, all };
}
