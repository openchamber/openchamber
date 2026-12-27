import { untracked } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { InputEscapeAction } from "./input/input";

export function projectFieldExit(options: { projectId: () => string; save: () => void }) {
  const closeDialog = InputEscapeAction();
  let left = false;
  let editedProject = untracked(options.projectId);
  const listed = () => useProjectsStore.getState().projects.some((project) => project.id === editedProject);
  let editedListed = listed();
  const leave = () => {
    if (left) return;
    left = true;
    if (editedListed && !listed()) return;
    if (untracked(options.projectId) === editedProject) options.save();
  };
  return {
    enter: () => {
      left = false;
      editedProject = untracked(options.projectId);
      editedListed = listed();
    },
    leave,
    escape: () => {
      leave();
      if (closeDialog) closeDialog();
      else useUIStore.getState().setSettingsDialogOpen(false);
    },
  };
}
