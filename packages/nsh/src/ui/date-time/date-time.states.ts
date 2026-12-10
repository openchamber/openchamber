export const FIXED_TODAY = "2026-03-18";

export type DatePickerState = {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  disablePast?: boolean;
  disabled?: boolean;
};

export type TimePillState = {
  id: string;
  value: string;
  use24Hour: boolean;
};

export const datePickerStates: DatePickerState[] = [
  { id: "date-value", label: "Date", value: "2026-03-24", placeholder: "Select date" },
  { id: "date-empty", label: "Start date", value: "", placeholder: "Select date" },
  { id: "date-disabled", label: "End date", value: "2026-03-24", placeholder: "Select date", disabled: true },
];

export const timePillStates: TimePillState[] = [
  { id: "time-12h", value: "14:05", use24Hour: false },
  { id: "time-24h", value: "09:30", use24Hour: true },
];

export const openDatePickerState: DatePickerState = {
  id: "date-open",
  label: "Date",
  value: "2026-03-24",
  placeholder: "Select date",
  disablePast: true,
};

export const TIME_LABELS = {
  hour: "Hours",
  minute: "Minutes",
  period: "Period",
  am: "AM",
  pm: "PM",
};
