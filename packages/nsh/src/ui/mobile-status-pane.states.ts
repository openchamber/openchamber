export const MOBILE_STATUS = "mobile-status-pane";
export const DIRECTORY = "/workspace/status-fixture";
export const SESSION = "ses_status_fixture";
export const TASK = "Publish the mobile release notes after the build is ready";

export type MobileStatusState = {
  id: string;
  allHidden?: boolean;
  invisible?: boolean;
  dialog?: boolean;
  empty?: boolean;
  width?: number;
  locale?: "ar" | "uk";
  lifecycle?: boolean;
};

export const mobileStatusStates: readonly MobileStatusState[] = [
  { id: MOBILE_STATUS },
  { id: `${MOBILE_STATUS}-empty`, empty: true },
  { id: `${MOBILE_STATUS}-hidden`, invisible: true },
  { id: `${MOBILE_STATUS}-all-hidden`, allHidden: true },
  { id: `${MOBILE_STATUS}-invisible-all-hidden`, allHidden: true, invisible: true },
  { id: `${MOBILE_STATUS}-dialog`, allHidden: true, invisible: true, dialog: true },
  { id: `${MOBILE_STATUS}-narrow`, width: 250 },
  { id: `${MOBILE_STATUS}-rtl`, allHidden: true, locale: "ar" },
  { id: `${MOBILE_STATUS}-uk`, allHidden: true, locale: "uk" },
  { id: `${MOBILE_STATUS}-lifecycle`, lifecycle: true },
];

export function mobileStatusState(id: string | null | undefined): MobileStatusState {
  return mobileStatusStates.find((state) => state.id === id) ?? mobileStatusStates[0];
}
