export const NEW_FOLDER_DIALOG_UNIT = "new-folder-dialog";

type NewFolderDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  open: boolean;
  projectLabel: string | null;
  sheet?: boolean;
};

const desktop = { width: 1280, height: 800, direction: "ltr", locale: "en", open: true, projectLabel: "OpenChamber" } as const;

export const newFolderDialogStates: readonly NewFolderDialogState[] = [
  { ...desktop, id: "new-folder-dialog-base" },
  { ...desktop, id: "new-folder-dialog-no-project", projectLabel: null },
  { ...desktop, id: "new-folder-dialog-closed", open: false },
  { ...desktop, id: "new-folder-dialog-narrow", width: 360, projectLabel: "An especially long project name that wraps above the folder name field" },
  { ...desktop, id: "new-folder-dialog-sheet", width: 390, height: 844, sheet: true, projectLabel: null },
  { ...desktop, id: "new-folder-dialog-rtl", direction: "rtl", locale: "ar", projectLabel: "مشروع لتوثيق إجراءات الإصدارات وإدارة قوائم المهام المشتركة" },
];

export function newFolderDialogState(id?: string | null) {
  return newFolderDialogStates.find((state) => state.id === id) ?? newFolderDialogStates[0];
}

export const newFolderDialogId = (state: string, part: string) => `${state}-${part}`;
