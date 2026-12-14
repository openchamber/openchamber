import { computed } from "nsh";

import type { ProjectIdentitySaveData } from "@/components/sections/projects/useProjectIdentityForm";
import type { ProjectEntry } from "@/lib/api/types";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { t } from "../../lib/i18n";
import { toast } from "../toast";
import { bindProjectIdentityAutoSave } from "./auto-save";
import { createProjectIdentityForm } from "./identity-form";

// The settings owner's identity binding: React's useProjectIdentityForm plus
// useProjectIdentityAutoSave. One computed snapshot feeds the header (pickIcon and the
// appearance controls), the General tab and the autosave queue, so a save always uploads the
// icon the user picked into the draft they saw.

type AgentUpdate = string | undefined | ((previous: string | undefined) => string | undefined);
type SaveFn = (data: ProjectIdentitySaveData) => void | Promise<void>;

const NOTICES = {
  unsupported: "settings.projects.page.toast.iconUnsupportedFormat",
  empty: "settings.projects.page.toast.iconEmpty",
  tooLarge: "settings.projects.page.toast.iconTooLarge",
  uploadFailed: "settings.projects.page.toast.uploadIconFailed",
  removeFailed: "settings.projects.page.toast.removeIconFailed",
  discoverFailed: "settings.projects.page.toast.discoverIconFailed",
  updated: "settings.projects.page.toast.iconUpdated",
  removed: "settings.projects.page.toast.iconRemoved",
  discovered: "settings.projects.page.toast.iconDiscovered",
  alreadySet: "settings.projects.page.toast.customIconAlreadySet",
} as const;
const SUCCESS = new Set<keyof typeof NOTICES>(["updated", "removed", "discovered", "alreadySet"]);

export function bindProjectIdentityForm(project: () => ProjectEntry, onSave: () => SaveFn) {
  const store = () => useProjectsStore.getState();
  const read = createProjectIdentityForm({
    project,
    imageFilterLabel: () => "Images",
    uploadIcon: (id, file) => store().uploadProjectIcon(id, file),
    removeIcon: (id) => store().removeProjectIcon(id),
    discoverIcon: (id) => store().discoverProjectIcon(id),
    report: (notice, detail) => {
      if (SUCCESS.has(notice)) toast.success(t(NOTICES[notice]));
      else toast.error(detail || t(NOTICES[notice]));
    },
  });
  const form = computed(() => {
    const state = read();
    return {
      ...state,
      setDefaultAgent: (value: AgentUpdate) =>
        state.setDefaultAgent(typeof value === "function" ? value(state.defaultAgent) : value),
    };
  });
  bindProjectIdentityAutoSave(form, onSave);
  return form;
}
