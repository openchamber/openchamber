export const INLINE_PICKER_FRUITS = ["apple", "apricot", "banana", "blueberry", "cherry"] as const;

export const INLINE_PICKER_TRIGGER = /:(\w*)$/;

export const useInlinePickerStates = [
  { id: "use-inline-picker-field", width: 360, direction: "ltr", value: "Pick a fruit " },
  { id: "use-inline-picker-field-rtl", width: 360, direction: "rtl", value: "اختر فاكهة " },
] as const;
