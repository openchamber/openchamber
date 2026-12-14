export type ConfigUpdateOverlayState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  isUpdating: boolean;
};

export const configUpdateOverlayStates: readonly ConfigUpdateOverlayState[] = [
  { id: "config-update-overlay-base", width: 320, height: 180, direction: "ltr", isUpdating: true },
  { id: "config-update-overlay-idle", width: 320, height: 180, direction: "ltr", isUpdating: false },
  { id: "config-update-overlay-narrow", width: 160, height: 180, direction: "ltr", isUpdating: true },
  { id: "config-update-overlay-rtl", width: 320, height: 180, direction: "rtl", isUpdating: true },
];

export const longUpdateMessage = "/workspace/".repeat(24) + "opencode.json";
