export type SessionWarmingCheckboxState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  read: "off" | "on" | "absent" | "pending" | "error";
  rejectSave?: boolean;
};

export const sessionWarmingCheckboxLocale = "fr";

export const sessionWarmingCheckboxStates: readonly SessionWarmingCheckboxState[] = [
  { id: "session-warming-checkbox-off", width: 320, direction: "ltr", read: "off" },
  { id: "session-warming-checkbox-on", width: 320, direction: "ltr", read: "on" },
  { id: "session-warming-checkbox-unset", width: 320, direction: "ltr", read: "absent" },
  { id: "session-warming-checkbox-loading", width: 320, direction: "ltr", read: "pending" },
  { id: "session-warming-checkbox-read-error", width: 320, direction: "ltr", read: "error" },
  { id: "session-warming-checkbox-save-error", width: 320, direction: "ltr", read: "off", rejectSave: true },
  { id: "session-warming-checkbox-narrow", width: 175, direction: "ltr", read: "off" },
  { id: "session-warming-checkbox-rtl", width: 320, direction: "rtl", read: "on" },
];
