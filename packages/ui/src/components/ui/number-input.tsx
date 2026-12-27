import * as React from "react"

import { useDeviceInfo } from "@/lib/device"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import "./control-states.css"
import { Icon } from "@/components/icon/Icon";

interface NumberInputProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> {
  value?: number
  onValueChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  containerClassName?: string
  fallbackValue?: number
  onClear?: () => void
  emptyLabel?: string
  deferExternalValueWhileFocused?: boolean
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function getStepDecimals(step: number) {
  if (!Number.isFinite(step)) return 0
  const stepString = String(step)
  if (stepString.includes("e-")) {
    const [, exp] = stepString.split("e-")
    return Number(exp) || 0
  }
  const parts = stepString.split(".")
  return parts.length === 2 ? parts[1]!.length : 0
}

function normalizeToStep(value: number, step: number) {
  const decimals = getStepDecimals(step)
  if (decimals <= 0) return value
  return Number(value.toFixed(decimals))
}

const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      value,
      onValueChange,
      min = -Infinity,
      max = Infinity,
      step = 1,
      className,
      containerClassName,
      onBlur,
      onFocus,
      onKeyDown,
      disabled,
      fallbackValue,
      onClear,
      emptyLabel = '—',
      deferExternalValueWhileFocused = false,
      ...props
    },
    ref
  ) => {
    const { t } = useI18n()
    const [draft, setDraft] = React.useState(() => (value == null ? '' : String(value)))
    const { isMobile } = useDeviceInfo()
    const id = React.useId()
    const label = props['aria-label']
    const isFocusedRef = React.useRef(false)
    const typedValueRef = React.useRef<number | null>(null)
    const ignoreNextClickRef = React.useRef(false)
    const swallowNextClickCleanupRef = React.useRef<(() => void) | null>(null)

    const swallowNextClick = React.useCallback(() => {
      swallowNextClickCleanupRef.current?.()

      const handleCaptureClick = (event: MouseEvent) => {
        event.preventDefault()
        event.stopPropagation()
        // oxlint-disable-next-line typescript/no-explicit-any
        ;(event as any).stopImmediatePropagation?.()
        swallowNextClickCleanupRef.current?.()
      }

      const timeoutId = window.setTimeout(() => {
        swallowNextClickCleanupRef.current?.()
      }, 700)

      const cleanup = () => {
        window.clearTimeout(timeoutId)
        document.removeEventListener('click', handleCaptureClick, true)
        swallowNextClickCleanupRef.current = null
      }

      swallowNextClickCleanupRef.current = cleanup
      document.addEventListener('click', handleCaptureClick, true)
    }, [])

    React.useEffect(() => {
      return () => {
        swallowNextClickCleanupRef.current?.()
      }
    }, [])

    React.useEffect(() => {
      if (isFocusedRef.current && (deferExternalValueWhileFocused || value === typedValueRef.current)) {
        return
      }
      typedValueRef.current = null
      setDraft(value == null ? '' : String(value))
    }, [deferExternalValueWhileFocused, value])

    const baseValue = React.useMemo(() => {
      if (value !== undefined) return value
      if (fallbackValue !== undefined) return fallbackValue
      if (Number.isFinite(min)) return min
      return 0
    }, [fallbackValue, min, value])

    const committedValueRef = React.useRef<number>(baseValue)

    React.useEffect(() => {
      committedValueRef.current = baseValue
    }, [baseValue])

    const commitValue = React.useCallback(
      (rawValue: number, typed = false) => {
        const clamped = clamp(rawValue, min, max)
        const normalized = normalizeToStep(clamped, step)
        committedValueRef.current = normalized
        typedValueRef.current = typed ? normalized : null
        onValueChange(normalized)
      },
      [max, min, onValueChange, step]
    )

    const settleDraft = React.useCallback(() => {
      if (draft.trim() === '') {
        if (!onClear) {
          setDraft(value == null ? '' : String(value))
        }
        return
      }

      const parsed = Number(draft)
      if (!Number.isFinite(parsed)) {
        setDraft(value == null ? '' : String(value))
        return
      }

      const clamped = clamp(parsed, min, max)
      const normalized = normalizeToStep(clamped, step)
      if (normalized !== value) {
        commitValue(parsed)
      }
      setDraft(String(normalized))
    }, [commitValue, draft, max, min, onClear, step, value])

    const handleChange = React.useCallback(
      (event: React.ChangeEvent<HTMLInputElement>) => {
        const nextDraft = event.target.value
        setDraft(nextDraft)

        if (nextDraft.trim() === '') {
          onClear?.()
          return
        }

        const parsed = Number(nextDraft)
        if (!Number.isFinite(parsed)) {
          return
        }

        if (deferExternalValueWhileFocused) {
          return
        }

        commitValue(parsed, true)
      },
      [commitValue, deferExternalValueWhileFocused, onClear]
    )

    const handleFocus = React.useCallback(
      (event: React.FocusEvent<HTMLInputElement>) => {
        isFocusedRef.current = true
        onFocus?.(event)
      },
      [onFocus]
    )

    const handleBlur = React.useCallback(
      (event: React.FocusEvent<HTMLInputElement>) => {
        isFocusedRef.current = false
        settleDraft()

        onBlur?.(event)
      },
      [onBlur, settleDraft]
    )

    const handleKeyDown = React.useCallback(
      (event: React.KeyboardEvent<HTMLInputElement>) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) {
          return
        }
        if (deferExternalValueWhileFocused && event.key === 'Enter') {
          settleDraft()
        }
      },
      [deferExternalValueWhileFocused, onKeyDown, settleDraft]
    )

    const incrementDisabled = Boolean(disabled || baseValue >= max)
    const decrementDisabled = Boolean(disabled || baseValue <= min)

    const handleMobileDecrement = () => {
      if (!decrementDisabled) {
        commitValue(committedValueRef.current - step)
      }
    }

    const handleMobileIncrement = () => {
      if (!incrementDisabled) {
        commitValue(committedValueRef.current + step)
      }
    }

    const handleMobileTouchActivate = (handler: () => void) => (event: React.TouchEvent) => {
      event.preventDefault()
      event.stopPropagation()
      ignoreNextClickRef.current = true
      swallowNextClick()
      handler()
    }

    const handleMobileClickActivate = (handler: () => void) => (event: React.MouseEvent) => {
      if (ignoreNextClickRef.current) {
        ignoreNextClickRef.current = false
        event.preventDefault()
        event.stopPropagation()
        return
      }
      handler()
    }

    const invalid = props['aria-invalid'] === true || props['aria-invalid'] === 'true' || undefined

    if (isMobile) {
      return (
        <div
          id={id}
          role={label ? 'group' : undefined}
          aria-label={label}
          data-invalid={invalid}
          className={cn(
            "oc-surface-elevated flex h-8 shrink-0 items-stretch overflow-x-hidden overflow-y-hidden rounded-md oc-raised oc-field bg-surface-elevated select-none overscroll-contain",
            "[-webkit-user-select:none] [-webkit-touch-callout:none]",
            containerClassName
          )}
        >
          <button
            type="button"
            id={`${id}-decrease`}
            aria-label={t('numberInput.actions.decreaseAria')}
            aria-labelledby={label ? `${id}-decrease ${id}` : undefined}
            disabled={decrementDisabled}
            onTouchStart={handleMobileTouchActivate(handleMobileDecrement)}
            onClick={handleMobileClickActivate(handleMobileDecrement)}
            className={cn(
              "grid h-full min-h-0 w-9 shrink-0 place-items-center overflow-x-hidden overflow-y-hidden p-0 leading-none touch-none",
              "text-muted-foreground",
              "disabled:pointer-events-none disabled:opacity-50",
              !decrementDisabled && "active:bg-interactive-active"
            )}
          >
            <Icon name="subtract" className="block h-4 w-4" />
          </button>

          <div
            className={cn(
              "flex h-full min-w-0 flex-1 items-center justify-center bg-transparent px-1.5",
              "text-center text-[1rem] leading-none text-foreground [font-variant-numeric:tabular-nums]",
              className
            )}
            aria-live="polite"
          >
            {value == null ? emptyLabel : draft}
          </div>

          <button
            type="button"
            id={`${id}-increase`}
            aria-label={t('numberInput.actions.increaseAria')}
            aria-labelledby={label ? `${id}-increase ${id}` : undefined}
            disabled={incrementDisabled}
            onTouchStart={handleMobileTouchActivate(handleMobileIncrement)}
            onClick={handleMobileClickActivate(handleMobileIncrement)}
            className={cn(
              "grid h-full min-h-0 w-9 shrink-0 place-items-center overflow-x-hidden overflow-y-hidden p-0 leading-none touch-none",
              "text-muted-foreground",
              "disabled:pointer-events-none disabled:opacity-50",
              !incrementDisabled && "active:bg-interactive-active"
            )}
          >
            <Icon name="add" className="block h-4 w-4" />
          </button>
        </div>
      )
    }

    return (
      <div
        data-invalid={invalid}
        className={cn(
          "oc-surface-elevated flex h-8 shrink-0 items-stretch overflow-x-hidden overflow-y-hidden rounded-md oc-raised oc-field caret-[var(--primary-base)] bg-surface-elevated",
          "transition-[background-color,border-color,box-shadow] duration-150 ease-in-out",
          containerClassName
        )}
      >
        <button
          type="button"
          aria-label={t('numberInput.actions.decreaseAria')}
          disabled={decrementDisabled}
          onClick={() => commitValue(committedValueRef.current - step)}
          className={cn(
            "flex h-full w-7 shrink-0 items-center justify-center overflow-x-hidden overflow-y-hidden p-0 leading-none touch-manipulation",
            "oc-control-focus rounded-md text-muted-foreground hover:text-foreground",
            "disabled:pointer-events-none disabled:opacity-50",
            "transition-colors duration-150 ease-in-out"
          )}
        >
          <Icon name="subtract" className="block h-3.5 w-3.5" />
        </button>
        <input
          {...props}
          ref={ref}
          type="text"
          inputMode={props.inputMode ?? 'numeric'}
          value={draft}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          className={cn(
            "h-full min-w-0 w-10 flex-1 bg-transparent px-1.5 text-center typography-ui-label leading-none text-foreground [font-variant-numeric:tabular-nums]",
            "placeholder:text-muted-foreground selection:bg-interactive-selection selection:text-interactive-selection-foreground",
            "appearance-none outline-none [appearance:textfield] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            "disabled:pointer-events-none disabled:cursor-not-allowed",
            className
          )}
        />
        <button
          type="button"
          aria-label={t('numberInput.actions.increaseAria')}
          disabled={incrementDisabled}
          onClick={() => commitValue(committedValueRef.current + step)}
          className={cn(
            "flex h-full w-7 shrink-0 items-center justify-center overflow-x-hidden overflow-y-hidden p-0 leading-none touch-manipulation",
            "oc-control-focus rounded-md text-muted-foreground hover:text-foreground",
            "disabled:pointer-events-none disabled:opacity-50",
            "transition-colors duration-150 ease-in-out"
          )}
        >
          <Icon name="add" className="block h-3.5 w-3.5" />
        </button>
      </div>
    )
  }
)
NumberInput.displayName = "NumberInput"

export { NumberInput }
