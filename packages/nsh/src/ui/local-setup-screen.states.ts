type FixtureProps = {
  platform: "macos" | "linux" | "windows" | "unknown";
  isDesktopApp?: boolean;
  pinnedBinary?: string;
  isFromRecovery?: boolean;
};

type State = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  props: FixtureProps;
  savedPath?: string;
  noRemoteAction?: boolean;
  initial?: "copied" | "checking" | "error" | "applying" | "hint";
  check?: "ready" | "unavailable" | "pending" | "offline" | "retry";
  pickerCancelled?: boolean;
  copyFailure?: boolean;
};

const WIDE = { width: 640, height: 680, direction: "ltr" } as const;
const WEB = { platform: "macos" } as const;
const DESKTOP = { platform: "macos", isDesktopApp: true } as const;
const WINDOWS = { platform: "windows", isDesktopApp: true } as const;

export const localSetupScreenStates: readonly State[] = [
  { ...WIDE, id: "local-setup-screen-base", props: WEB },
  { ...WIDE, id: "local-setup-screen-windows", props: WINDOWS },
  { ...WIDE, id: "local-setup-screen-recovery", props: { ...DESKTOP, isFromRecovery: true }, check: "ready" },
  { ...WIDE, id: "local-setup-screen-recovery-no-action", props: { ...DESKTOP, isFromRecovery: true }, noRemoteAction: true },
  {
    ...WIDE,
    id: "local-setup-screen-pinned",
    props: { ...DESKTOP, pinnedBinary: "/opt/organization/managed-tools/opencode/releases/current/bin/opencode" },
    savedPath: "/usr/local/bin/opencode",
  },
  { ...WIDE, id: "local-setup-screen-copied", props: WEB, initial: "copied" },
  { ...WIDE, id: "local-setup-screen-checking", props: WEB, initial: "checking", check: "pending" },
  { ...WIDE, id: "local-setup-screen-check-pending", props: WEB, check: "pending" },
  { ...WIDE, id: "local-setup-screen-check-retry", props: WEB, check: "retry" },
  { ...WIDE, id: "local-setup-screen-error", props: WEB, initial: "error" },
  { ...WIDE, id: "local-setup-screen-applying", props: DESKTOP, savedPath: "/usr/local/bin/opencode", initial: "applying" },
  { ...WIDE, id: "local-setup-screen-hint", props: WEB, initial: "hint" },
  { ...WIDE, id: "local-setup-screen-windows-hint", props: WINDOWS, initial: "hint" },
  { ...WIDE, id: "local-setup-screen-unknown", props: { platform: "unknown" }, copyFailure: true },
  { ...WIDE, id: "local-setup-screen-narrow", width: 390, props: { platform: "linux" }, check: "offline" },
  { ...WIDE, id: "local-setup-screen-rtl", width: 440, direction: "rtl", locale: "ar", props: WINDOWS, pickerCancelled: true },
];

export function localSetupScreenState(id: string) {
  return localSetupScreenStates.find((state) => state.id === id) ?? localSetupScreenStates[0];
}

export const DEMO_SELECTED_PATH = "  /opt/opencode/bin/opencode  ";
