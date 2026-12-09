export const buttonVariants = [
  "default",
  "destructive",
  "info",
  "neutral",
  "outline",
  "chip",
  "secondary",
  "ghost",
  "link",
] as const;

export const buttonSizes = ["default", "sm", "xs", "lg", "icon"] as const;

export type ButtonVariant = (typeof buttonVariants)[number];
export type ButtonSize = (typeof buttonSizes)[number];

export type ButtonState = {
  id: string;
  variant: ButtonVariant;
  size: ButtonSize;
  label: string;
  disabled?: boolean;
  pressed?: boolean;
};

export const buttonRows: ButtonState[][] = buttonVariants.map((variant) => [
  ...buttonSizes.map((size) => ({
    id: `${variant}-${size}`,
    variant,
    size,
    label: size === "icon" ? "+" : "Button",
  })),
  { id: `${variant}-disabled`, variant, size: "default" as const, label: "Disabled", disabled: true },
  ...(variant === "chip"
    ? [{ id: "chip-pressed", variant, size: "default" as const, label: "Pressed", pressed: true }]
    : []),
]);
