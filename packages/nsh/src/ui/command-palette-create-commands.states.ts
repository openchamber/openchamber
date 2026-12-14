export type CreateCommandsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  isVSCodeRuntime?: boolean;
};

export const createCommandsStates: readonly CreateCommandsState[] = [
  { id: "create-commands-standard", width: 360, direction: "ltr", locale: "en" },
  { id: "create-commands-vscode", width: 360, direction: "ltr", locale: "en", isVSCodeRuntime: true },
  { id: "create-commands-narrow", width: 126, direction: "ltr", locale: "en" },
  { id: "create-commands-rtl", width: 360, direction: "rtl", locale: "ar" },
];

export const createCommandsFrameHeight = 176;
