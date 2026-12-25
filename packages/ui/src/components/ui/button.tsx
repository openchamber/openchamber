import * as React from "react"
import type { VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { Slot } from "@/components/ui/slot"
import { buttonVariants } from "@/components/ui/button-variants"
import { Icon } from "@/components/icon/Icon"
import { Spinner } from "./spinner"

function ButtonFeedback({ state, children }: {
  state?: "pending" | "success" | null
  children: React.ReactNode
}) {
  return (
    <span className="relative inline-flex min-w-0 items-center justify-center gap-[inherit]">
      <span data-slot="button-label" className={cn("inline-flex min-w-0 items-center justify-center gap-[inherit]", state && "opacity-0")}>
        {children}
      </span>
      {state && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {state === "pending" ? <Spinner className="size-3.5" /> : <Icon name="check" className="size-4" />}
        </span>
      )}
    </span>
  )
}

function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"
  const typeProps = asChild
    ? (type === undefined ? {} : { type })
    : { type: type ?? "button" }

  return (
    <Comp
      data-slot="button"
      data-size={size ?? undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      {...typeProps}
      {...props}
    />
  )
}

export { Button, ButtonFeedback }
