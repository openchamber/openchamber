import * as React from "react"

import { holdGlassRedrawGuard } from "@/lib/glassRedrawGuard"

function GlassRedrawGuard(): null {
  React.useLayoutEffect(holdGlassRedrawGuard, [])
  return null
}

export { GlassRedrawGuard }
