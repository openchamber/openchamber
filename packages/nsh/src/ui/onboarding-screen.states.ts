import type { OnboardingScreenMode } from "./onboarding-screen";

export type OnboardingScreenState = { id: string; mode: OnboardingScreenMode; direction: "ltr" | "rtl"; localAvailable: boolean };

export const ONBOARDING_FRAME = { width: 960, height: 680 };

const CHOOSER: OnboardingScreenState = { id: "onboarding-chooser", mode: "first-launch", direction: "ltr", localAvailable: true };

export const onboardingScreenStates: readonly OnboardingScreenState[] = [
  CHOOSER,
  { id: "onboarding-chooser-remote-only", mode: "first-launch", direction: "ltr", localAvailable: false },
  { id: "onboarding-local-setup", mode: "local-setup", direction: "ltr", localAvailable: true },
  { id: "onboarding-recovery", mode: "recovery", direction: "ltr", localAvailable: true },
  { id: "onboarding-recovery-rtl", mode: "recovery", direction: "rtl", localAvailable: true },
];

export const onboardingStateOf = (id: string | null | undefined): OnboardingScreenState => (
  onboardingScreenStates.find((state) => state.id === id) ?? CHOOSER
);

export const ONBOARDING_RECOVERY_HOST = { url: "https://studio.example.com", label: "Studio" };
