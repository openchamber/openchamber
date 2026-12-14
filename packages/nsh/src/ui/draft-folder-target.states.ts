import type { DraftFolderTargetProps } from "./draft-folder-target";

export type DraftFolderTargetState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<DraftFolderTargetProps, "open" | "folderName">;
  destination?: "requested-worktree" | "missing-folder" | "different-directory";
};

export const initialFolderName = "Plans";
export const renamedFolderName = "Renamed";
const longFolderName = "Planificación de la próxima versión y documentación para colaboradores";

export const draftFolderTargetStates: readonly DraftFolderTargetState[] = [
  { id: "draft-folder-target-base", width: 320, direction: "ltr", props: { open: true, folderName: initialFolderName } },
  { id: "draft-folder-target-closed", width: 320, direction: "ltr", props: { open: false, folderName: initialFolderName } },
  { id: "draft-folder-target-unassigned", width: 320, direction: "ltr", props: { open: true } },
  { id: "draft-folder-target-empty-name", width: 320, direction: "ltr", props: { open: true, folderName: "" } },
  { id: "draft-folder-target-narrow", width: 160, direction: "ltr", props: { open: true, folderName: longFolderName } },
  { id: "draft-folder-target-rtl", width: 225, direction: "rtl", props: { open: true, folderName: "خطة الإصدار القادم وتوثيق تغييرات المشروع للمساهمين" } },
  { id: "draft-folder-target-pending-worktree", width: 320, direction: "ltr", props: { open: true }, destination: "requested-worktree" },
  { id: "draft-folder-target-missing-folder", width: 320, direction: "ltr", props: { open: true }, destination: "missing-folder" },
  { id: "draft-folder-target-different-directory", width: 320, direction: "ltr", props: { open: true }, destination: "different-directory" },
];

export const draftFolderActions = [
  { id: "draft-folder-target-rename", labelKey: "sessions.sidebar.folderItem.renameAria" },
  { id: "draft-folder-target-scope", labelKey: "chat.chatInput.draftPicker.projectTitle" },
  { id: "draft-folder-target-delete", labelKey: "sessions.sidebar.folderItem.deleteFolderAria" },
] as const;
