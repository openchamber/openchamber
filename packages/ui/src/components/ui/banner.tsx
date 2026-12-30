import * as React from "react"

import { Icon } from "@/components/icon/Icon"
import type { IconName } from "@/components/icon/icons"
import { cn } from "@/lib/utils"

type BannerTone = "neutral" | "info" | "success" | "warning" | "error"

const TONES = {
  neutral: { surface: "bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)]", icon: "text-muted-foreground", name: "information" },
  info: { surface: "bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)]", icon: "text-[var(--status-info)]", name: "information" },
  success: { surface: "bg-[color-mix(in_srgb,var(--status-success)_8%,transparent)]", icon: "text-[var(--status-success)]", name: "checkbox-circle" },
  warning: { surface: "bg-[color-mix(in_srgb,var(--status-warning)_8%,transparent)]", icon: "text-[var(--status-warning)]", name: "alert" },
  error: { surface: "bg-[color-mix(in_srgb,var(--status-error)_8%,transparent)]", icon: "text-[var(--status-error)]", name: "error-warning" },
} as const satisfies Record<BannerTone, { surface: string; icon: string; name: IconName }>

type BannerProps = {
  tone?: BannerTone
  icon?: IconName
  title?: React.ReactNode
  action?: React.ReactNode
  className?: string
  children?: React.ReactNode
}

export function Banner({ tone = "neutral", icon, title, action, className, children }: BannerProps) {
  const look = TONES[tone]
  return (
    <div data-slot="banner" data-tone={tone} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5 forced-colors:border", look.surface, className)}>
      <div className="flex min-w-0 flex-1 basis-54.5 items-start gap-2.5">
        <span className={cn("flex h-[1lh] shrink-0 items-center typography-ui-label", look.icon)}>
          <Icon name={icon ?? look.name} className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5 break-words">
          {title ? <p className="typography-ui-label font-medium text-foreground">{title}</p> : null}
          {children ? <div className={cn("typography-meta", title ? "text-muted-foreground" : "text-foreground")}>{children}</div> : null}
        </div>
      </div>
      {action ? <div className="ms-auto flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  )
}
