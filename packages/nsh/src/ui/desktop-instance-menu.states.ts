export type DesktopInstanceMenuFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  desktop: boolean;
};

export const DESKTOP_INSTANCE_TRIGGER_CLASS = "flex h-7 max-w-full items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-interactive-hover hover:text-foreground";

export const desktopInstanceMenuStates: readonly DesktopInstanceMenuFixtureState[] = [
  { id: "desktop-instance-menu", width: 240, direction: "ltr", desktop: true },
  { id: "desktop-instance-menu-browser", width: 240, direction: "ltr", desktop: false },
  { id: "desktop-instance-menu-narrow", width: 80, direction: "ltr", desktop: true },
  { id: "desktop-instance-menu-rtl", width: 240, direction: "rtl", desktop: true },
];
