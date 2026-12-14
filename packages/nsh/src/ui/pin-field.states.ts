export type PinFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    disabled?: boolean;
    invalid?: boolean;
    resetKey?: number;
  };
  afterComplete?: "disable" | "reset";
};

export const pinFieldStates: readonly PinFieldState[] = [
  { id: "pin-field-base", width: 320, direction: "ltr", props: {} },
  { id: "pin-field-disabled", width: 320, direction: "ltr", props: { disabled: true } },
  { id: "pin-field-invalid", width: 320, direction: "ltr", props: { invalid: true } },
  { id: "pin-field-invalid-disabled", width: 320, direction: "ltr", props: { invalid: true, disabled: true } },
  { id: "pin-field-submitting", width: 320, direction: "ltr", props: {}, afterComplete: "disable" },
  { id: "pin-field-reset", width: 320, direction: "ltr", props: { resetKey: 0 }, afterComplete: "reset" },
  { id: "pin-field-narrow", width: 168, direction: "ltr", props: {} },
  { id: "pin-field-rtl", width: 320, direction: "rtl", props: {} },
];
