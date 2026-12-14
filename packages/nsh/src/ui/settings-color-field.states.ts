import type { SettingsColorFieldProps } from "./settings-color-field";

type ColorFieldState = {
  id: string;
  width: number;
  direction?: "rtl";
  disabled?: true;
  props: Pick<SettingsColorFieldProps, "value" | "legacyCss" | "presets" | "hexAlways">;
};

export const translatedPresets = [
  {
    value: "keyword",
    paint: "var(--syntax-keyword)",
    title: "لون الكلمات المفتاحية في الشيفرة",
    label: "لون الكلمات المفتاحية في الشيفرة",
  },
  {
    value: "string",
    paint: "var(--syntax-string)",
    title: "لون السلاسل النصية في الشيفرة",
    label: "لون السلاسل النصية في الشيفرة",
  },
];

export const arabicColorFieldLabels = {
  empty: "بلا لون",
  swatch: (color: string) => `اللون ${color}`,
  custom: "لون مخصص",
  hex: "رمز اللون الست عشري",
};

export const settingsColorFieldStates: readonly ColorFieldState[] = [
  { id: "settings-color-field-base", width: 440, props: { value: "" } },
  { id: "settings-color-field-preset", width: 440, props: { value: "#30A46C" } },
  { id: "settings-color-field-legacy", width: 440, props: { value: "keyword", legacyCss: "var(--syntax-keyword)" } },
  { id: "settings-color-field-custom", width: 440, props: { value: "#123ABC" } },
  { id: "settings-color-field-invalid", width: 440, props: { value: "rebeccapurple" } },
  { id: "settings-color-field-hex-always", width: 440, props: { value: "", hexAlways: true } },
  { id: "settings-color-field-empty-presets", width: 440, props: { value: "", presets: [] } },
  { id: "settings-color-field-disabled", width: 440, disabled: true, props: { value: "", hexAlways: true } },
  { id: "settings-color-field-narrow", width: 144, props: { value: "#123ABC" } },
  {
    id: "settings-color-field-rtl",
    width: 320,
    direction: "rtl",
    props: { value: "keyword", hexAlways: true, presets: translatedPresets },
  },
];
