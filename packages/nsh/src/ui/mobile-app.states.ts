export const MOBILE_APP_ID = "mobile-app";
export const MOBILE_FIXTURE_MACHINE = "Workstation with a long display name";

export type MobileFixture = {
  name: string;
  native?: boolean;
  endpoint?: boolean;
  fontsReady?: boolean;
  recovery?: boolean;
  waiting?: boolean;
  machine?: boolean;
  connected?: boolean;
  reconnecting?: boolean;
  restore?: boolean;
  updating?: boolean;
  spaces?: boolean;
  width: number;
  height: number;
  layout?: "tablet" | "one-panel" | "two-panels";
  rtl?: boolean;
};

export const mobileAppStates: readonly MobileFixture[] = [
  { name: "fonts", fontsReady: false, width: 390, height: 800 },
  { name: "native-fonts", native: true, endpoint: true, fontsReady: false, width: 390, height: 800 },
  { name: "web-waiting", width: 390, height: 800 },
  { name: "web-recovery", recovery: true, width: 390, height: 800 },
  { name: "native-waiting", native: true, endpoint: true, width: 390, height: 800 },
  { name: "native-recovery", native: true, endpoint: true, recovery: true, width: 390, height: 800 },
  { name: "auto-connect", native: true, waiting: true, machine: true, width: 390, height: 800 },
  { name: "welcome", native: true, width: 390, height: 800 },
  { name: "welcome-unreachable", native: true, machine: true, width: 390, height: 800 },
  { name: "phone", connected: true, width: 390, height: 800 },
  { name: "reconnecting", reconnecting: true, width: 390, height: 800 },
  { name: "native-chat", native: true, endpoint: true, connected: true, width: 390, height: 800 },
  { name: "restoring", native: true, endpoint: true, connected: true, restore: true, width: 390, height: 800 },
  { name: "updating", connected: true, updating: true, width: 390, height: 800 },
  { name: "spaces", connected: true, spaces: true, width: 390, height: 800 },
  { name: "tablet", connected: true, layout: "tablet", width: 780, height: 920 },
  { name: "one-panel", connected: true, layout: "one-panel", width: 950, height: 920 },
  { name: "two-panels", connected: true, layout: "two-panels", width: 1180, height: 820 },
  { name: "narrow-rtl", connected: true, width: 320, height: 800, rtl: true },
];
