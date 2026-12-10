export type InputState = {
  id: string;
  label: string;
  size?: "default" | "compact";
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
};

export const inputStates: InputState[] = [
  { id: "input-placeholder", label: "Name", placeholder: "Project name" },
  { id: "input-value", label: "Path", value: "~/projects/openchamber" },
  { id: "input-compact", label: "Filter", size: "compact", placeholder: "Filter" },
  { id: "input-compact-value", label: "Port", size: "compact", value: "4096" },
  { id: "input-invalid", label: "Email", value: "not an email", invalid: true },
  { id: "input-disabled", label: "Token", value: "sk-disabled", disabled: true },
  { id: "input-disabled-placeholder", label: "Locked", placeholder: "Locked", disabled: true },
];
