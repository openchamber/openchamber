import type { RecoveryVariant } from "@/components/onboarding/DesktopConnectionRecovery";

export type RecoveryScreenFixtureState = {
  id: string;
  frame: { width: number; height: number };
  direction: "ltr" | "rtl";
  variant: RecoveryVariant;
  hostUrl?: string;
  hostLabel?: string;
  showRemoteForm?: boolean;
  isRetrying?: boolean;
  localAvailable?: boolean;
};

const FRAME = { width: 960, height: 720 };
const HOST = { hostUrl: "https://build-box.example.com:4096", hostLabel: "build-box" };

export const recoveryScreenStates: readonly RecoveryScreenFixtureState[] = [
  { id: "recovery-screen", frame: FRAME, direction: "ltr", variant: "local-unavailable" },
  { id: "recovery-screen-remote-unreachable", frame: FRAME, direction: "ltr", variant: "remote-unreachable", ...HOST },
  { id: "recovery-screen-remote-incompatible", frame: FRAME, direction: "ltr", variant: "remote-incompatible", ...HOST },
  { id: "recovery-screen-remote-wrong-service", frame: FRAME, direction: "ltr", variant: "remote-wrong-service", ...HOST },
  { id: "recovery-screen-remote-missing", frame: FRAME, direction: "ltr", variant: "remote-missing", ...HOST },
  { id: "recovery-screen-missing-default-host", frame: FRAME, direction: "ltr", variant: "missing-default-host" },
  { id: "recovery-screen-retrying", frame: FRAME, direction: "ltr", variant: "remote-unreachable", isRetrying: true, ...HOST },
  { id: "recovery-screen-no-local", frame: FRAME, direction: "ltr", variant: "remote-unreachable", localAvailable: false, ...HOST },
  { id: "recovery-screen-remote-form", frame: FRAME, direction: "ltr", variant: "remote-unreachable", showRemoteForm: true, ...HOST },
  { id: "recovery-screen-remote-form-wrong-service", frame: FRAME, direction: "ltr", variant: "remote-wrong-service", showRemoteForm: true, ...HOST },
  { id: "recovery-screen-remote-form-no-local", frame: FRAME, direction: "ltr", variant: "remote-unreachable", showRemoteForm: true, localAvailable: false, ...HOST },
  { id: "recovery-screen-narrow", frame: { width: 390, height: 720 }, direction: "ltr", variant: "remote-unreachable", ...HOST },
  { id: "recovery-screen-rtl", frame: FRAME, direction: "rtl", variant: "remote-unreachable", ...HOST },
];

export function recoveryScreenState(unit: string | undefined) {
  return recoveryScreenStates.find(({ id }) => id === unit) ?? recoveryScreenStates[0];
}
