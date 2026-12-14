export type PermissionDefaultModeFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    agentName?: string;
  };
};

export const permissionDefaultModeFieldStates: readonly PermissionDefaultModeFieldState[] = [
  { id: "permission-default-mode-field-base", width: 560, direction: "ltr", props: { agentName: "build" } },
  { id: "permission-default-mode-field-narrow", width: 280, direction: "ltr", props: { agentName: "build" } },
  { id: "permission-default-mode-field-rtl", width: 560, direction: "rtl", props: {} },
];
