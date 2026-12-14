export type SettingsPanelKey = "pairing" | "password" | "missing";

export type SettingsStackedPanelsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  active: SettingsPanelKey;
  focusOnShow?: boolean;
  switchable?: boolean;
  empty?: boolean;
};

export const settingsStackedPanelsStates: readonly SettingsStackedPanelsState[] = [
  { id: "settings-stacked-panels-base", width: 380, direction: "ltr", active: "pairing" },
  { id: "settings-stacked-panels-focus", width: 380, direction: "ltr", active: "pairing", focusOnShow: true, switchable: true },
  { id: "settings-stacked-panels-missing", width: 380, direction: "ltr", active: "missing" },
  { id: "settings-stacked-panels-narrow", width: 200, direction: "ltr", active: "password" },
  { id: "settings-stacked-panels-rtl", width: 380, direction: "rtl", active: "password" },
  { id: "settings-stacked-panels-empty", width: 380, direction: "ltr", active: "missing", empty: true },
];

export const stackClass = "bg-muted";
export const panelClass = "flex flex-col gap-2 p-2";
export const fieldClass = "block h-6 w-full min-w-0 resize-none bg-background px-2 text-start text-[14px] leading-[20px] text-foreground focus:bg-interactive-hover";
export const buttonClass = "flex h-6 items-center justify-center bg-background px-2 text-[14px] leading-[20px] text-foreground";
export const interactiveButtonClass = `${buttonClass} hover:bg-interactive-hover active:bg-interactive-active`;
export const descriptionClass = "h-20 text-start text-[14px] leading-[20px] text-muted-foreground";
export const descriptionKey = "settings.machines.add.sshInstallInfo";
