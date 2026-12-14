import type { DialogsProps } from "./file-operation-dialogs";

type StateProps = Pick<DialogsProps, "activeDialog" | "dialogData" | "dialogInputValue" | "isDialogSubmitting">;

const file = { path: "docs/report.md", name: "report.md", type: "file" } as const;
const directory = { path: "docs", name: "docs", type: "directory" } as const;
const defaults: StateProps = {
  activeDialog: "createFile",
  dialogData: directory,
  dialogInputValue: "report.md",
  isDialogSubmitting: false,
};

function state(name: string, props: Partial<StateProps> = {}, width = 300, direction: "ltr" | "rtl" = "ltr") {
  return { id: `file-operation-dialogs-${name}`, width, direction, props: { ...defaults, ...props } };
}

export const fileOperationDialogsStates = [
  state("base"),
  state("folder", { activeDialog: "createFolder", dialogData: null, dialogInputValue: "notes" }),
  state("rename", { activeDialog: "rename", dialogData: file, dialogInputValue: file.name }),
  state("delete", { activeDialog: "delete", dialogData: directory, dialogInputValue: "" }),
  state("empty", { dialogData: null, dialogInputValue: "" }),
  state("whitespace", { activeDialog: "createFolder", dialogInputValue: "   " }),
  state("submitting", { isDialogSubmitting: true }),
  state("delete-submitting", { activeDialog: "delete", dialogData: file, isDialogSubmitting: true }),
  state("rename-no-name", { activeDialog: "rename", dialogData: { path: file.path }, dialogInputValue: "" }),
  state("narrow", { activeDialog: "delete", dialogData: null }, 224),
  state("rtl", {
    activeDialog: "rename",
    dialogData: {
      path: "docs/ملخص-نتائج-المراجعة-النهائية-للمشروع-والملاحظات-الإضافية.md",
      name: "ملخص نتائج المراجعة النهائية للمشروع والملاحظات الإضافية.md",
      type: "file",
    },
    dialogInputValue: "ملخص-نتائج-المراجعة-النهائية-للمشروع-والملاحظات-الإضافية.md",
  }, 300, "rtl"),
  state("closed", { activeDialog: null, dialogData: null, dialogInputValue: "" }),
];

export type DialogsState = (typeof fileOperationDialogsStates)[number];

export const FILE_OPERATION_FRAME_HEIGHT = 264;
const COLUMN_WIDTH = 312;
const COLUMNS = 4;

export function fileOperationDialogFrames(selected?: string) {
  const states = selected ? fileOperationDialogsStates.filter(({ id }) => id === selected) : fileOperationDialogsStates;
  return {
    locale: !selected || states[0]?.direction === "rtl" ? "ar" as const : "en" as const,
    width: selected ? states[0]?.width ?? COLUMN_WIDTH : COLUMNS * COLUMN_WIDTH,
    height: FILE_OPERATION_FRAME_HEIGHT * Math.ceil(states.length / COLUMNS),
    frames: states.map((state, index) => ({
      ...state,
      left: (index % COLUMNS) * COLUMN_WIDTH,
      top: Math.floor(index / COLUMNS) * FILE_OPERATION_FRAME_HEIGHT,
    })),
  };
}
