export type DropdownTriggerSize = "default" | "mobile" | "touch";

export type DropdownTriggerState = {
  id: string;
  label: string;
  size?: DropdownTriggerSize;
  inline?: boolean;
  open?: boolean;
  invalid?: boolean;
  disabled?: boolean;
};

export const dropdownTriggerStates: DropdownTriggerState[] = [
  { id: "trigger-default", label: "Weekly" },
  { id: "trigger-mobile", label: "Weekly", size: "mobile" },
  { id: "trigger-touch", label: "Weekly", size: "touch" },
  { id: "trigger-open", label: "Weekly", open: true },
  { id: "trigger-invalid", label: "Pick a day", invalid: true },
  { id: "trigger-disabled", label: "Weekly", disabled: true },
  { id: "trigger-inline", label: "Claude Sonnet", inline: true },
  { id: "trigger-inline-open", label: "Claude Sonnet", inline: true, open: true },
];
