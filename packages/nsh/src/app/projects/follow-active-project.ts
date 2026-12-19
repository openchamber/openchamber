import { effect, untracked } from "nsh";
import { Data } from "openchamber-native";

import { useProjectsStore } from "@/stores/useProjectsStore";

import { select } from "../../state/bind";

export function followActiveProject(switchProject: (path: string | null) => void = Data.switchProject): void {
  const active = select(useProjectsStore, (state) => {
    if (!state.hasServerSnapshot) return undefined;
    return state.projects.find((project) => project.id === state.activeProjectId)?.path ?? null;
  });
  let followed: string | null | undefined;
  effect(() => {
    const path = active();
    if (path === undefined) return;
    const before = followed;
    followed = path;
    if (before === undefined || before === path) return;
    untracked(() => switchProject(path));
  });
}
