export type MobileAccountSheetsState = {
  id: `mobile-account-sheets-${string}`;
  label: string;
  width: 320 | 420;
  locale: "en" | "ar";
  keys?: "setup" | "enrolment";
  notifications?: "ask" | "blocked";
  permission?: "on" | "blocked" | "error" | "pending";
};

export const mobileAccountSheetsStates: readonly MobileAccountSheetsState[] = [
  { id: "mobile-account-sheets-closed", label: "Closed", width: 420, locale: "en" },
  { id: "mobile-account-sheets-setup", label: "Set up keys", width: 420, locale: "en", keys: "setup" },
  { id: "mobile-account-sheets-enrolment", label: "Enrol device", width: 420, locale: "en", keys: "enrolment" },
  { id: "mobile-account-sheets-notifications", label: "Ask for notifications", width: 420, locale: "en", notifications: "ask", permission: "on" },
  { id: "mobile-account-sheets-busy", label: "Permission pending", width: 420, locale: "en", notifications: "ask", permission: "pending" },
  { id: "mobile-account-sheets-denied", label: "Permission denied", width: 420, locale: "en", notifications: "ask", permission: "blocked" },
  { id: "mobile-account-sheets-error", label: "Permission unavailable", width: 420, locale: "en", notifications: "ask", permission: "error" },
  { id: "mobile-account-sheets-narrow", label: "Both sheets", width: 320, locale: "en", keys: "setup", notifications: "ask", permission: "on" },
  { id: "mobile-account-sheets-rtl", label: "Blocked in Arabic", width: 420, locale: "ar", notifications: "blocked" },
];

export const mobileAccountSheetsIds = {
  keys: "mobile-account-sheets-keys-dialog",
  notifications: "mobile-account-sheets-notifications-dialog",
  turnOn: "mobile-account-sheets-notifications-dialog-turn-on",
  notNow: "mobile-account-sheets-notifications-dialog-not-now",
  closed: "mobile-account-sheets-no-dialog",
  blocked: "mobile-account-sheets-permission-blocked",
};
