import { cva } from "class-variance-authority"

import { cn } from "@/lib/utils"

import "./control-states.css"

const SOLID = [
  "oc-control-solid oc-control-ink oc-control-focus-outside",
  "bg-[var(--oc-control-solid)] text-[var(--oc-control-ink)]",
  "hover:bg-[color-mix(in_srgb,var(--oc-control-solid)_90%,var(--oc-control-ink))]",
  "active:bg-[color-mix(in_srgb,var(--oc-control-solid)_83%,var(--oc-control-ink))]",
].join(" ")

const SOLID_DANGER = [
  "oc-control-danger oc-control-focus-outside",
  "bg-[var(--status-error)] text-[var(--oc-control-danger-ink)]",
  "hover:bg-[color-mix(in_srgb,var(--status-error)_90%,var(--oc-control-danger-away))]",
  "active:bg-[color-mix(in_srgb,var(--status-error)_80%,var(--oc-control-danger-away))]",
].join(" ")

const SOFT = [
  "bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] text-foreground",
  "hover:bg-[color-mix(in_srgb,var(--foreground)_11%,transparent)]",
  "active:bg-[color-mix(in_srgb,var(--foreground)_15%,transparent)] data-[popup-open]:bg-[color-mix(in_srgb,var(--foreground)_15%,transparent)]",
].join(" ")

const SOFT_LIT = "shadow-[inset_0_0.5px_0_0_color-mix(in_srgb,var(--foreground)_8%,transparent)]"

export const buttonVariants = cva(
  [
    "oc-control-focus group relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md typography-ui-label font-medium shrink-0 select-none",
    "transition-[background-color,border-color,color,opacity] duration-150 ease-out outline-none",
    "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
    "disabled:pointer-events-none disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default: SOLID,
        destructive:
          "text-[var(--error-text)] hover:text-[color-mix(in_srgb,var(--error-text)_78%,var(--foreground))] active:text-[color-mix(in_srgb,var(--error-text)_65%,var(--foreground))]",
        "destructive-confirm": SOLID_DANGER,
        info: "bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)] text-[var(--info-text)] hover:bg-[color-mix(in_srgb,var(--status-info)_11%,transparent)] active:bg-[color-mix(in_srgb,var(--status-info)_15%,transparent)]",
        neutral: SOFT,
        outline: cn(SOFT, SOFT_LIT),
        chip: cn(
          "text-muted-foreground hover:text-foreground",
          "aria-pressed:bg-interactive-selection aria-pressed:text-interactive-selection-foreground",
          "aria-pressed:hover:bg-interactive-selection aria-pressed:hover:text-interactive-selection-foreground",
        ),
        secondary: SOFT,
        ghost:
          "text-muted-foreground hover:text-foreground active:text-foreground focus-visible:text-foreground data-[popup-open]:text-foreground aria-expanded:text-foreground",
        link: "text-[var(--primary-text)] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3 has-[>svg]:px-2.5 has-[[data-slot=button-label]>svg]:px-2.5",
        sm: "h-7 gap-1.5 px-2.5 has-[>svg]:px-2 has-[[data-slot=button-label]>svg]:px-2",
        xs: "h-6 gap-1 px-2 typography-micro has-[>svg]:px-1.5 has-[[data-slot=button-label]>svg]:px-1.5 rounded-[calc(5px*var(--oc-corners,1))]",
        lg: "h-9 px-4 has-[>svg]:px-3.5 has-[[data-slot=button-label]>svg]:px-3.5",
        icon: "size-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)
