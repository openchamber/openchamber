export type CheckboxState = {
  id: string;
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
};

export const checkboxStates: CheckboxState[] = [
  { id: "unchecked", label: "Unchecked", checked: false },
  { id: "checked", label: "Checked", checked: true },
  { id: "indeterminate", label: "Indeterminate", checked: false, indeterminate: true },
  { id: "disabled-unchecked", label: "Disabled", checked: false, disabled: true },
  { id: "disabled-checked", label: "Disabled checked", checked: true, disabled: true },
];
