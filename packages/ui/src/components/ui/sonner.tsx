"use client"

import * as React from "react"
import { Toaster as Sonner, useSonner } from "sonner"
import type { ToasterProps } from "sonner"
import { formatMessage, getLocaleDirection, useI18nStore } from "@/lib/i18n"
import { buttonVariants } from "@/components/ui/button-variants"
import { Spinner } from "@/components/ui/spinner"
import { KEEP_TOAST_REACHABLE_CLASS } from "@/components/ui/toast"
import { useSetAsideSettingsFilesToast } from "@/hooks/useSetAsideSettingsFilesToast"
import "./sonner.css"

type ToastPosition = NonNullable<ToasterProps["position"]>

const MIRRORED_POSITION = {
  "top-left": "top-right",
  "top-right": "top-left",
  "bottom-left": "bottom-right",
  "bottom-right": "bottom-left",
  "top-center": "top-center",
  "bottom-center": "bottom-center",
} as const satisfies Record<ToastPosition, ToastPosition>

function useIsDarkTheme() {
  const getIsDark = () =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  const [isDark, setIsDark] = React.useState(getIsDark)

  React.useEffect(() => {
    const update = () => setIsDark(getIsDark())
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })
    update()
    return () => observer.disconnect()
  }, [])

  return isDark
}

function useToastsOutOfTabOrder(container: HTMLElement | null) {
  React.useEffect(() => {
    if (!container) return

    const applyToAll = () => {
      container
        .querySelectorAll<HTMLElement>('[data-sonner-toast][tabindex="0"]')
        .forEach((el) => el.setAttribute("tabindex", "-1"))
    }

    applyToAll()

    const observer = new MutationObserver(applyToAll)
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["tabindex"],
    })

    return () => observer.disconnect()
  }, [container])
}

const TOAST_CLOSE_MARK = (
  <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
    <circle className="oc-toast-ring" cx="12" cy="12" r="10" pathLength="100" fill="none" stroke="currentColor" strokeWidth="1.25" transform="rotate(-90 12 12)" />
    <path d="M8.75 8.75l6.5 6.5m0-6.5l-6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
)

type ToastLayout = "corner" | "banner"

const CLOSE_BUTTON =
  "oc-control-focus flex size-[var(--toast-row)] shrink-0 items-center justify-center rounded-full !border-0 !bg-transparent p-0 !text-muted-foreground hover:!text-foreground"
const TOAST =
  "oc-toast oc-glass-popover oc-glass-floating group/toast toast flex w-[var(--width)] items-start gap-2 rounded-xl ps-3.5 text-foreground data-[expanded=false]:data-[front=false]:[&>*]:opacity-0 [&_[data-button]]:self-center"
const TITLE = "typography-ui-label font-medium text-foreground py-[calc((var(--toast-row)-1lh)/2)]"
const ICON =
  "relative flex h-[var(--toast-row)] w-[1.0625rem] shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-[1.0625rem]"

const CORNER_CLASS_NAMES = {
  closeButton: `${CLOSE_BUTTON} absolute top-2.5 end-2`,
  toast: `${TOAST} flex-wrap py-2.5 pe-3.5 has-[[data-close-button]]:pe-[calc(var(--toast-row)+0.875rem)] [&_[data-button]]:ms-auto [&_[data-cancel]+[data-button]]:ms-0`,
  content: "flex min-w-0 flex-col [[data-icon]+&]:max-w-[calc(100%-1.5625rem)] [[data-sonner-toast]:has([data-cancel])_&]:w-full",
  title: TITLE,
  icon: ICON,
}

const BANNER_CLASS_NAMES = {
  closeButton: `${CLOSE_BUTTON} order-last self-center`,
  toast: `${TOAST} py-2.5 pe-2 [--toast-row:2.25rem] [&_[data-button]]:shrink-0`,
  content: "flex min-w-0 flex-1 flex-col",
  title: TITLE,
  icon: ICON,
}

const Toaster = ({ position = "bottom-right", layout = "corner", ...props }: ToasterProps & { layout?: ToastLayout }) => {
  const direction = getLocaleDirection(useI18nStore((state) => state.locale))
  const closeLabel = formatMessage(useI18nStore((state) => state.dictionary), "dialog.common.actions.close")
  const isDark = useIsDarkTheme()
  const [container, setContainer] = React.useState<HTMLElement | null>(null)
  useToastsOutOfTabOrder(container)
  useSetAsideSettingsFilesToast()
  const spread = useSonner().toasts.some((toast) => toast.className?.split(" ").includes(KEEP_TOAST_REACHABLE_CLASS))
  const layoutClassNames = layout === "banner" ? BANNER_CLASS_NAMES : CORNER_CLASS_NAMES

  return (
    <Sonner
      ref={setContainer}
      theme={isDark ? "dark" : "light"}
      dir={direction}
      position={direction === "rtl" ? MIRRORED_POSITION[position] : position}
      className={`toaster group font-sans${spread ? " oc-toaster-spread" : ""}`}
      expand={spread}
      visibleToasts={spread ? Infinity : undefined}
      closeButton
      icons={{ loading: <Spinner className="size-[1.0625rem]" />, close: TOAST_CLOSE_MARK }}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: closeLabel,
        classNames: {
          ...layoutClassNames,
          description: "typography-meta !text-muted-foreground",
          actionButton: buttonVariants({ variant: "secondary", size: "xs" }),
          cancelButton: buttonVariants({ variant: "ghost", size: "xs" }),
          success: "[&_[data-icon]]:!text-[var(--status-success)]",
          error: "[&_[data-icon]]:!text-[var(--status-error)]",
          warning: "[&_[data-icon]]:!text-[var(--status-warning)]",
          info: "[&_[data-icon]]:!text-[var(--status-info)]",
        },
      }}
      style={
        {
          "--width": "min(22.25rem, calc(100vw - 48px))",
          "--toast-row": "1.5rem",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
