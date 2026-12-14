export type ContextWindowState = {
  id: string;
  width: number;
  platform?: "darwin" | "linux" | "win32";
  macosMajor?: number;
  side?: "left" | "right";
  locale?: "ar";
  directory?: string;
  title?: string;
  centerOpen?: boolean;
  sideOpen?: boolean;
};

export const contextDirectory = "/working/release-notes";
export const contextSession = "context-session";
const states: readonly ContextWindowState[] = [
  { id: "base", width: 670, directory: contextDirectory },
  { id: "no-directory", width: 670 },
  { id: "center-open", width: 670, directory: contextDirectory, centerOpen: true },
  { id: "side-open", width: 850, directory: contextDirectory, sideOpen: true },
  { id: "mac-current", width: 650, platform: "darwin", macosMajor: 26, title: "Prepare the release", directory: contextDirectory },
  { id: "mac-old", width: 650, platform: "darwin", macosMajor: 15, directory: contextDirectory },
  { id: "mac-intermediate", width: 650, platform: "darwin", macosMajor: 20, directory: contextDirectory },
  { id: "windows-right", width: 650, platform: "win32", side: "right", directory: contextDirectory },
  { id: "windows-left", width: 650, platform: "win32", side: "left", directory: contextDirectory },
  { id: "linux-native", width: 650, platform: "linux", directory: contextDirectory },
  { id: "narrow", width: 290, platform: "win32", side: "right", title: "A very long followed session title that has to fit beside the system controls", directory: contextDirectory },
  { id: "rtl", width: 350, platform: "win32", side: "left", locale: "ar", title: "تحضير ملاحظات الإصدار", directory: contextDirectory },
  { id: "windows-path", width: 650, platform: "win32", side: "right", directory: "C:\\Users\\Example\\checkout\\" },
];
export const contextWindowState = (id: string) => states.find((state) => state.id === id) ?? states[0];
