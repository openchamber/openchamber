export type SwitchSize = "default" | "sm";

export type SwitchState = {
  id: string;
  checked: boolean;
  size: SwitchSize;
  disabled?: boolean;
  loading?: boolean;
  label: string;
};

export const switchRows: SwitchState[][] = (["default", "sm"] as const).map((size) => [
  { id: `switch-${size}-off`, checked: false, size, label: "Off" },
  { id: `switch-${size}-on`, checked: true, size, label: "On" },
  { id: `switch-${size}-off-disabled`, checked: false, size, disabled: true, label: "Off, disabled" },
  { id: `switch-${size}-on-disabled`, checked: true, size, disabled: true, label: "On, disabled" },
  { id: `switch-${size}-loading`, checked: true, size, loading: true, label: "Loading" },
]);

export const switchRtlRow: SwitchState[] = [
  { id: "switch-rtl-off", checked: false, size: "default", label: "Off, right to left" },
  { id: "switch-rtl-on", checked: true, size: "default", label: "On, right to left" },
  { id: "switch-rtl-sm-on", checked: true, size: "sm", label: "Small, on, right to left" },
];
