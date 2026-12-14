# Reasoning body hook

Import `useReasoningBody`, `ReasoningScroll`, and `REASONING_BODY_EXIT_MS` from `src/ported/hooks/useReasoningBody.ts` in the Native Shell ports of `ReasoningBody`, `ReasoningPart`, and the native reasoning and notice disclosure rows where they use those exports. The React hook's three arguments are unchanged; the native view consumes the returned `contentStyle`.

- Assign the animated outer view to `contentRef.current` and the native scroller to `scrollBoxRef.current`. The owner uses `useHook` and reads its returned accessor in native bindings.
- Forward layout for the scroll viewport and its content to `onScrollBoxLayout` and `onContentLayout`. These replace DOM geometry and the `ResizeObserver`. Wheel and touch events go on the scroll frame; the native scroll event captures offset and end proximity.
- The outer body's open and closed sizes use NSH ref-scoped layout animation. The clip is released after 200 ms. The owner still controls when to unmount the closing body and any independent opacity or transform animation.

No standalone React test targets this hook. Integration depends on wiring the native scroller's ref and events through the reasoning body port.
