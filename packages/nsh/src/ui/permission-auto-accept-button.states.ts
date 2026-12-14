import type { PermissionAutoAcceptButtonProps } from "./permission-auto-accept-button";

type StateProps = Pick<PermissionAutoAcceptButtonProps,
  "footerIconButtonClass" | "iconSizeClass" | "permissionMode" | "isInteractive" | "modesLock" | "withTooltip"
>;

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: StateProps;
};

const buttonClass = "flex cursor-pointer items-center justify-center text-foreground transition-none outline-none focus:outline-none flex-shrink-0 disabled:cursor-not-allowed";
const desktop = {
  footerIconButtonClass: `${buttonClass} h-6 w-6`,
  iconSizeClass: "h-4 w-4",
  isInteractive: true,
  withTooltip: true,
};

export const permissionButtonIds = {
  pluginMissing: "permission-auto-accept-button-plugin-missing",
  ask: "permission-auto-accept-button-ask",
  safety: "permission-auto-accept-button-safety",
  auto: "permission-auto-accept-button-auto",
  inactive: "permission-auto-accept-button-inactive",
  remote: "permission-auto-accept-button-remote",
  narrow: "permission-auto-accept-button-narrow",
  vscode: "permission-auto-accept-button-vscode",
  rtl: "permission-auto-accept-button-rtl",
};

export const permissionFixtureLocale = "fr";
const ids = permissionButtonIds;

export const permissionAutoAcceptButtonStates: readonly State[] = [
  { id: ids.pluginMissing, width: 1120, direction: "ltr", props: { ...desktop, permissionMode: "ask", modesLock: "pluginMissing" } },
  { id: ids.ask, width: 320, direction: "ltr", props: { ...desktop, permissionMode: "ask" } },
  { id: ids.safety, width: 320, direction: "ltr", props: { ...desktop, permissionMode: "safety" } },
  { id: ids.auto, width: 320, direction: "ltr", props: { ...desktop, permissionMode: "auto" } },
  { id: ids.inactive, width: 320, direction: "ltr", props: { ...desktop, permissionMode: "ask", isInteractive: false } },
  { id: ids.remote, width: 320, direction: "ltr", props: { ...desktop, permissionMode: "ask", modesLock: "remoteOpenCode" } },
  {
    id: ids.narrow, width: 64, direction: "ltr",
    props: { footerIconButtonClass: `${buttonClass} h-8 w-8`, iconSizeClass: "h-[18px] w-[18px]", isInteractive: true, permissionMode: "ask" },
  },
  { id: ids.vscode, width: 320, direction: "ltr", props: { ...desktop, footerIconButtonClass: `${buttonClass} h-5 w-5`, permissionMode: "ask" } },
  { id: ids.rtl, width: 320, direction: "rtl", props: { ...desktop, permissionMode: "safety" } },
];
