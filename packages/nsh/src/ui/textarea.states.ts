export type TextareaState = {
  id: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  invalid?: boolean;
  simple?: boolean;
  label: string;
};

export const textareaStates: TextareaState[] = [
  { id: "textarea-empty", value: "", placeholder: "Describe the change", label: "Description" },
  { id: "textarea-filled", value: "Keep the sidebar width\nacross restarts.", placeholder: "Describe the change", label: "Description, filled" },
  { id: "textarea-disabled", value: "", placeholder: "Describe the change", disabled: true, label: "Description, disabled" },
  { id: "textarea-invalid", value: "Too short", placeholder: "Describe the change", invalid: true, label: "Description, invalid" },
  { id: "textarea-simple", value: "A simple field", placeholder: "Notes", simple: true, label: "Notes" },
];

export const TEXTAREA_WIDTH = 280;
