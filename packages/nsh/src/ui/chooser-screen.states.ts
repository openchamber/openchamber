export type ChooserScreenState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: {
    localAvailable: boolean;
    platform: "macos" | "linux" | "windows";
    isDesktopApp: boolean;
  };
};

export const chooserScreenStates: readonly ChooserScreenState[] = [
  { id: "chooser-local", width: 640, height: 720, direction: "ltr", props: { localAvailable: true, platform: "macos", isDesktopApp: false } },
  { id: "chooser-no-local", width: 640, height: 320, direction: "ltr", props: { localAvailable: false, platform: "macos", isDesktopApp: false } },
  { id: "chooser-narrow", width: 320, height: 820, direction: "ltr", props: { localAvailable: true, platform: "macos", isDesktopApp: false } },
  { id: "chooser-rtl", width: 640, height: 720, direction: "rtl", props: { localAvailable: true, platform: "macos", isDesktopApp: false } },
  { id: "chooser-windows", width: 640, height: 860, direction: "ltr", props: { localAvailable: true, platform: "windows", isDesktopApp: false } },
  { id: "chooser-linux", width: 640, height: 720, direction: "ltr", props: { localAvailable: true, platform: "linux", isDesktopApp: false } },
  { id: "chooser-desktop", width: 640, height: 780, direction: "ltr", props: { localAvailable: true, platform: "macos", isDesktopApp: true } },
  { id: "chooser-desktop-no-local", width: 640, height: 720, direction: "ltr", props: { localAvailable: false, platform: "macos", isDesktopApp: true } },
];
