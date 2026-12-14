# usePinWidthThroughLayoutAnimation

`main-layout` calls this hook under `useHook` and applies its returned style to the absolutely positioned chat wrapper. Keep the wrapper's parent clipped. The layout owner supplies the active animation and width-drag state, the chat area and text column widths measured at animation start, and each moving panel's physical side, current width and next target width. The animation must publish its initial inputs before the widths change. A new target during the same animation should update those native inputs.

Native layout values replace DOM queries, inline-width parsing and mutation observers. The current area minus the remaining panel growth is the final chat width. The chat stays against the unmoving edge; no pin is needed while the final width still fits the initially capped text column. A width drag clears the pin for the remainder of the animation. The hook returns no inline style after settlement, restoring the normal full-inset layout.

No colocated React test exists. The layout owner still drives the native animation and scroll anchoring.
