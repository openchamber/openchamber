export type NumberInputState = {
  id: string;
  label: string;
  value: number | null;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  placeholder?: string;
  clearable?: boolean;
};

export const numberInputStates: NumberInputState[] = [
  { id: "number-value", label: "Retries", value: 100, min: 0, max: 200, step: 5 },
  { id: "number-at-min", label: "Workers", value: 0, min: 0, max: 200, step: 5 },
  { id: "number-at-max", label: "Limit", value: 200, min: 0, max: 200, step: 5 },
  { id: "number-decimal", label: "Scale", value: 1.5, min: 0, max: 10, step: 0.5 },
  { id: "number-empty", label: "Timeout", value: null, min: 1, max: 600, placeholder: "Auto", clearable: true },
  { id: "number-disabled", label: "Port", value: 42, min: 0, max: 100, disabled: true },
];

export const numberInputMobileStates: NumberInputState[] = [
  { id: "number-mobile-value", label: "Retries", value: 100, min: 0, max: 200, step: 5 },
  { id: "number-mobile-at-min", label: "Workers", value: 0, min: 0, max: 200, step: 5 },
  { id: "number-mobile-at-max", label: "Limit", value: 200, min: 0, max: 200, step: 5 },
  { id: "number-mobile-empty", label: "Timeout", value: null, min: 1, max: 600, clearable: true },
  { id: "number-mobile-disabled", label: "Port", value: 42, min: 0, max: 100, disabled: true },
];
