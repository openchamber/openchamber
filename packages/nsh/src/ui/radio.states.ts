export type RadioState = {
  id: string;
  checked: boolean;
  disabled?: boolean;
  label: string;
};

export const radioStates: RadioState[] = [
  { id: "radio-off", checked: false, label: "Off" },
  { id: "radio-on", checked: true, label: "On" },
  { id: "radio-off-disabled", checked: false, disabled: true, label: "Off, disabled" },
  { id: "radio-on-disabled", checked: true, disabled: true, label: "On, disabled" },
];
