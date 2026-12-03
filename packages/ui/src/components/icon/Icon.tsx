import React from "react"
import { cn } from "@/lib/utils"
import { ensureSpriteSymbol } from "./iconSprite"
import type { IconName } from "./icons"
import { DIRECTIONAL_ICONS } from "./directionalIcons"


interface IconProps extends React.ComponentPropsWithoutRef<"svg"> {
  name: IconName
}

export const Icon = React.memo(({ name, className, ...rest }: IconProps) => {
  // Inline sprite injection during render – must run before <use> tries
  // to resolve the #oc-* reference during the same commit.
  if (typeof document !== "undefined") {
    ensureSpriteSymbol(name)
  }

  return (
    <svg
      className={cn("remixicon", className)}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-directional={DIRECTIONAL_ICONS.has(name) ? "" : undefined}
      {...rest}
    >
      <use href={`#oc-${name}`} />
    </svg>
  )
})

Icon.displayName = "Icon"
