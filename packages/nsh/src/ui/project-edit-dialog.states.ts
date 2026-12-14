import type { ProjectEntry } from "@/lib/api/types";

const UNIT = "project-edit-dialog";

export type ProjectEditDialogState = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  props: { open: boolean; project: ProjectEntry | null };
};

const project = { id: "project-edit-example", path: "/workspace/atlas", label: "Atlas" };
const desktop = { width: 1280, height: 800, locale: "en" } as const;
const open = { open: true, project };

export const projectEditDialogStates = [
  { ...desktop, id: `${UNIT}-base`, props: open },
  { ...desktop, id: `${UNIT}-closed`, props: { ...open, open: false } },
  { ...desktop, id: `${UNIT}-empty`, props: { ...open, project: null } },
  { ...desktop, id: `${UNIT}-no-project-id`, props: { ...open, project: { ...project, id: "" } } },
  { ...desktop, id: `${UNIT}-unnamed`, props: { ...open, project: { ...project, label: "" } } },
  { ...desktop, id: `${UNIT}-narrow`, width: 390, height: 660, props: open },
  {
    ...desktop,
    id: `${UNIT}-rtl`,
    locale: "ar",
    props: {
      ...open,
      project: {
        ...project,
        label: "مشروع أطلس لتوثيق أدوات فرق التطوير في كل مساحات العمل المشتركة",
        path: "/workspace/atlas/documentation/shared-tooling/engineering/platform-and-release-notes",
      },
    },
  },
] as const satisfies readonly ProjectEditDialogState[];

export function projectEditDialogState(id: string | undefined): ProjectEditDialogState {
  return projectEditDialogStates.find((state) => state.id === id) ?? projectEditDialogStates[0];
}

export const projectEditTabNames = ["general", "actions", "worktrees", "environment"] as const;
