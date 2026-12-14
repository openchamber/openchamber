import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import type { IconName } from "./icon";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  project: DraftTargetProject;
  part: "icon" | "label";
  labelClassName?: string;
  fitLabel?: string;
  labelKey?: "layout.mainTab.chat";
  projectIconName?: IconName;
  projectIconColor?: "syntax-keyword";
  image?: "loaded" | "pending" | "invalid";
};

const base = { width: 320, direction: "ltr" } as const;
const project = { id: "orchard", path: "/projects/orchard" };
const upload = { mime: "image/svg+xml", source: "custom", updatedAt: 1 } as const;
const background = "#6b95d0";

export const draftProjectLabelStates: readonly State[] = [
  {
    ...base, id: "draft-project-label-folder", part: "icon",
    project: { ...project, icon: "unknown", color: "unknown" },
  },
  {
    ...base, id: "draft-project-label-folder-color", part: "icon",
    project: { ...project, color: "#b35017" },
  },
  {
    ...base, id: "draft-project-label-preset", part: "icon",
    project: { ...project, icon: "code" }, projectIconName: "code-box",
  },
  {
    ...base, id: "draft-project-label-preset-color", part: "icon",
    project: { ...project, icon: "rocket", color: "keyword" },
    projectIconName: "rocket", projectIconColor: "syntax-keyword",
  },
  {
    ...base, id: "draft-project-label-image", part: "icon", image: "loaded",
    project: { ...project, id: "draft-icon-loaded", iconImage: upload, iconBackground: background },
  },
  {
    ...base, id: "draft-project-label-image-pending", part: "icon", image: "pending",
    project: { ...project, id: "draft-icon-pending", iconImage: upload, iconBackground: background },
  },
  {
    ...base, id: "draft-project-label-image-invalid", part: "icon", image: "invalid",
    project: { ...project, id: "draft-icon-invalid", iconImage: upload, icon: "code" }, projectIconName: "code-box",
  },
  {
    ...base, id: "draft-project-label-image-no-version", part: "icon",
    project: { ...project, iconImage: { ...upload, updatedAt: 0 } },
  },
  {
    ...base, id: "draft-project-label-base", part: "label", project: { ...project, label: "  Orchard  " },
  },
  {
    ...base, id: "draft-project-label-path", part: "label", project: { ...project, label: " ", path: "/projects/field-notes///" },
  },
  {
    ...base, id: "draft-project-label-root", part: "label", project: { ...project, path: "/" },
  },
  {
    ...base, id: "draft-project-label-folded", part: "label",
    project: { ...project, label: "Orchard tools" }, labelClassName: "sr-only w-0 max-w-[16rem]", fitLabel: "project",
  },
  {
    ...base, id: "draft-project-label-narrow", width: 112, part: "label",
    project: { ...project, label: "Orchard project notes and release planning for the next growing season" },
    labelClassName: "max-w-[16rem] truncate", fitLabel: "project",
  },
  {
    ...base, id: "draft-project-label-rtl", direction: "rtl", part: "label", labelKey: "layout.mainTab.chat",
    project: { ...project, kind: "chat", path: "", icon: "code", color: "#b35017" }, projectIconName: "code-box",
  },
];
