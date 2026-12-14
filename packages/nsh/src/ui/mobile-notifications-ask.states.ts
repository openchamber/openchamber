export const mobileNotificationsAskUnit = "mobile-notifications-ask";

type MobileNotificationsAskState = {
  id: `${typeof mobileNotificationsAskUnit}-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "de" | "ar";
  props: { ask: { blocked: boolean } | null };
  permission: "blocked" | "pending" | "on" | "error";
};

const prompt = { ask: { blocked: false } };
const blocked = { ask: { blocked: true } };

export const mobileNotificationsAskStates: readonly MobileNotificationsAskState[] = [
  { id: "mobile-notifications-ask-base", width: 1280, direction: "ltr", locale: "en", props: prompt, permission: "blocked" },
  { id: "mobile-notifications-ask-closed", width: 1280, direction: "ltr", locale: "en", props: { ask: null }, permission: "blocked" },
  { id: "mobile-notifications-ask-blocked", width: 1280, direction: "ltr", locale: "en", props: blocked, permission: "blocked" },
  { id: "mobile-notifications-ask-pending", width: 1280, direction: "ltr", locale: "en", props: prompt, permission: "pending" },
  { id: "mobile-notifications-ask-granted", width: 1280, direction: "ltr", locale: "en", props: prompt, permission: "on" },
  { id: "mobile-notifications-ask-error", width: 1280, direction: "ltr", locale: "en", props: prompt, permission: "error" },
  { id: "mobile-notifications-ask-narrow", width: 320, direction: "ltr", locale: "de", props: blocked, permission: "blocked" },
  { id: "mobile-notifications-ask-rtl", width: 390, direction: "rtl", locale: "ar", props: prompt, permission: "blocked" },
];

export function mobileNotificationsAskState(id: string | null | undefined): MobileNotificationsAskState {
  return mobileNotificationsAskStates.find((state) => state.id === id) ?? mobileNotificationsAskStates[0];
}
