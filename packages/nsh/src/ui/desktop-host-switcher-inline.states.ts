export const desktopHostSwitcherInlineLocale = "uk";

export const desktopHostSwitcherInlineBase = "desktop-host-switcher-inline-base";
export const desktopHostSwitcherInlineDialog = `${desktopHostSwitcherInlineBase}-dialog`;
export const desktopHostSwitcherInlineOpenState = {
  id: "desktop-host-switcher-inline-open",
  from: desktopHostSwitcherInlineBase,
  props: { open: true },
} as const;

export type DesktopHostSwitcherInlineState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { isDesktopShell?: boolean };
};

export const desktopHostSwitcherInlineStates: readonly DesktopHostSwitcherInlineState[] = [
  { id: desktopHostSwitcherInlineBase, width: 320, direction: "ltr", props: { isDesktopShell: true } },
  { id: "desktop-host-switcher-inline-narrow", width: 168, direction: "ltr", props: { isDesktopShell: true } },
  { id: "desktop-host-switcher-inline-rtl", width: 320, direction: "rtl", props: { isDesktopShell: true } },
  { id: "desktop-host-switcher-inline-browser", width: 320, direction: "ltr", props: {} },
];
