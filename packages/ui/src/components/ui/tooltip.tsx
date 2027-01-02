import * as React from "react"
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip"

import { cn } from "@/lib/utils"
import { GlassRedrawGuard } from "./glass-redraw-guard"

const MOBILE_LONG_PRESS_DELAY = 600
const MOBILE_LONG_PRESS_CLOSE_DELAY = 1600
const MOBILE_LONG_PRESS_MOVE_TOLERANCE = 10
const FIRST_TOOLTIP_DELAY_MS = 400

type TooltipRootContextValue = {
  delayDuration?: number;
  handlePointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  handlePointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  handlePointerEnd: () => void;
  handleClickCapture: (event: React.MouseEvent<HTMLElement>) => void;
  handleContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
};

const TooltipRootContext = React.createContext<TooltipRootContextValue | null>(null)

type AsChildRenderProps = {
  render?: React.ReactElement;
  children?: React.ReactNode;
};

class TooltipPartBoundary extends React.Component<{
  children: React.ReactNode;
  fallback?: React.ReactNode;
}, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }

    return this.props.children;
  }
}

type ProviderProps = React.ComponentProps<typeof BaseTooltip.Provider> & {
  delayDuration?: number;
  skipDelayDuration?: number;
};

function TooltipProvider({
  delayDuration = FIRST_TOOLTIP_DELAY_MS,
  skipDelayDuration,
  delay,
  closeDelay,
  ...props
}: ProviderProps) {
  return (
    <BaseTooltip.Provider
      delay={delay ?? delayDuration}
      closeDelay={closeDelay ?? skipDelayDuration}
      {...props}
    />
  )
}

type TooltipRootProps = React.ComponentProps<typeof BaseTooltip.Root> & {
  delayDuration?: number
}

type TooltipChangeEventDetails = Parameters<NonNullable<TooltipRootProps['onOpenChange']>>[1]

function Tooltip({
  delayDuration,
  open,
  onOpenChange,
  ...props
}: TooltipRootProps) {
  const [longPressOpen, setLongPressOpen] = React.useState(false)
  const longPressTimeoutRef = React.useRef<number | null>(null)
  const closeTimeoutRef = React.useRef<number | null>(null)
  const startPointRef = React.useRef<{ x: number; y: number } | null>(null)
  const suppressClickRef = React.useRef(false)
  const controlled = open !== undefined
  const tooltipOpen = controlled ? open : longPressOpen

  const clearLongPressTimeout = React.useCallback(() => {
    if (longPressTimeoutRef.current !== null) {
      window.clearTimeout(longPressTimeoutRef.current)
      longPressTimeoutRef.current = null
    }
  }, [])

  const clearCloseTimeout = React.useCallback(() => {
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current)
      closeTimeoutRef.current = null
    }
  }, [])

  const setTooltipOpen = React.useCallback((nextOpen: boolean) => {
    if (!controlled) {
      setLongPressOpen(nextOpen)
    }
  }, [controlled])

  const contextValue = React.useMemo<TooltipRootContextValue>(() => ({
    delayDuration,
    handlePointerDown: (event) => {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') {
        return
      }

      clearLongPressTimeout()
      clearCloseTimeout()
      startPointRef.current = { x: event.clientX, y: event.clientY }

      longPressTimeoutRef.current = window.setTimeout(() => {
        if (controlled) {
          return
        }

        suppressClickRef.current = true
        setTooltipOpen(true)
      }, MOBILE_LONG_PRESS_DELAY)
    },
    handlePointerMove: (event) => {
      const startPoint = startPointRef.current

      if (!startPoint) {
        return
      }

      const movedX = Math.abs(event.clientX - startPoint.x)
      const movedY = Math.abs(event.clientY - startPoint.y)

      if (movedX > MOBILE_LONG_PRESS_MOVE_TOLERANCE || movedY > MOBILE_LONG_PRESS_MOVE_TOLERANCE) {
        clearLongPressTimeout()
        startPointRef.current = null
      }
    },
    handlePointerEnd: () => {
      clearLongPressTimeout()
      startPointRef.current = null

      if (suppressClickRef.current) {
        clearCloseTimeout()
        closeTimeoutRef.current = window.setTimeout(() => {
          suppressClickRef.current = false
          setTooltipOpen(false)
        }, MOBILE_LONG_PRESS_CLOSE_DELAY)
      }
    },
    handleClickCapture: (event) => {
      if (!suppressClickRef.current) {
        return
      }

      suppressClickRef.current = false
      event.preventDefault()
      event.stopPropagation()
    },
    handleContextMenu: (event) => {
      if (!suppressClickRef.current) {
        return
      }

      event.preventDefault()
    },
  }), [clearCloseTimeout, clearLongPressTimeout, controlled, delayDuration, setTooltipOpen])

  React.useEffect(() => {
    return () => {
      clearLongPressTimeout()
      clearCloseTimeout()
    }
  }, [clearCloseTimeout, clearLongPressTimeout])

  const handleOpenChange = React.useCallback((nextOpen: boolean, event: TooltipChangeEventDetails) => {
    onOpenChange?.(nextOpen, event)
    if (!controlled && !event.isCanceled) {
      setLongPressOpen(nextOpen)
    }
  }, [controlled, onOpenChange])

  return (
    <TooltipRootContext.Provider value={contextValue}>
      <BaseTooltip.Root open={tooltipOpen} onOpenChange={handleOpenChange} {...props} />
    </TooltipRootContext.Provider>
  )
}

function TooltipTrigger({
  asChild,
  children,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onClickCapture,
  onContextMenu,
  ...props
}: React.ComponentProps<typeof BaseTooltip.Trigger> & { asChild?: boolean }) {
  const tooltipRoot = React.useContext(TooltipRootContext)
  const renderProps: AsChildRenderProps = asChild && React.isValidElement(children)
    ? { render: children as React.ReactElement }
    : { children };
  return (
    <TooltipPartBoundary fallback={children}>
      <BaseTooltip.Trigger
        data-slot="tooltip-trigger"
        delay={tooltipRoot?.delayDuration}
        onPointerDown={(event) => {
          onPointerDown?.(event)
          tooltipRoot?.handlePointerDown(event)
        }}
        onPointerMove={(event) => {
          onPointerMove?.(event)
          tooltipRoot?.handlePointerMove(event)
        }}
        onPointerUp={(event) => {
          onPointerUp?.(event)
          tooltipRoot?.handlePointerEnd()
        }}
        onPointerCancel={(event) => {
          onPointerCancel?.(event)
          tooltipRoot?.handlePointerEnd()
        }}
        onClickCapture={(event) => {
          tooltipRoot?.handleClickCapture(event)
          if (event.defaultPrevented) {
            return
          }

          onClickCapture?.(event)
        }}
        onContextMenu={(event) => {
          tooltipRoot?.handleContextMenu(event)
          if (event.defaultPrevented) {
            return
          }

          onContextMenu?.(event)
        }}
        {...props}
        {...renderProps}
      />
    </TooltipPartBoundary>
  )
}

type ContentProps = React.ComponentProps<typeof BaseTooltip.Popup> & {
  sideOffset?: React.ComponentProps<typeof BaseTooltip.Positioner>["sideOffset"];
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  anchor?: React.ComponentProps<typeof BaseTooltip.Positioner>["anchor"];
  collisionAvoidance?: React.ComponentProps<typeof BaseTooltip.Positioner>["collisionAvoidance"];
  collisionPadding?: React.ComponentProps<typeof BaseTooltip.Positioner>["collisionPadding"];
  surface?: "label" | "card";
};

function TooltipContent({
  className,
  sideOffset = 0,
  side,
  align,
  children,
  style,
  anchor,
  collisionAvoidance,
  collisionPadding,
  surface = "label",
  ...props
}: ContentProps) {
  return (
    <TooltipPartBoundary>
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={sideOffset} side={side} align={align} anchor={anchor} collisionAvoidance={collisionAvoidance} collisionPadding={collisionPadding} className="z-[130]">
          <BaseTooltip.Popup
            data-slot="tooltip-content"
            className={cn(
              surface === "card"
                ? "oc-glass-popover oc-glass-floating rounded-xl px-3 py-1.5"
                : "oc-glass-tooltip rounded-md px-[9px] py-[5px] forced-colors:border",
              "text-[var(--surface-elevated-foreground)] oc-popup-motion data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95 data-[instant]:transition-none data-[instant]:duration-0 z-50 w-fit origin-[var(--transform-origin)] overflow-hidden typography-meta text-balance",
              className
            )}
            style={{ ...style }}
            {...props}
          >
            {children}
            <GlassRedrawGuard />
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </TooltipPartBoundary>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
