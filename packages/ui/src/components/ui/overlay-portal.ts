import * as React from "react"
import { createPortal } from "react-dom"
import { OverlayContainerContext } from "./overlay-container"

export function OverlayPortal({ children }: { children: React.ReactNode }) {
  return createPortal(children, React.useContext(OverlayContainerContext) ?? document.body)
}
