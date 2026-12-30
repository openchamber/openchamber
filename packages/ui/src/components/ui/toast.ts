"use client"

import { isValidElement, type MouseEvent, type ReactNode } from "react"
import { toast as sonnerToast } from "sonner"
import type { ExternalToast } from "sonner"
import { copyTextToClipboard } from '@/lib/clipboard'
import { formatMessage, useI18nStore } from '@/lib/i18n/store'
import { flattenNotificationText, sanitizeNotificationText } from '@/sync/notification-record'
import {
  appendNotification,
  markNotificationRead,
  type NotificationAction,
  type NotificationSource,
  type NotificationSeverity,
} from '@/sync/notification-store'

type OpenChamberToastOptions = ExternalToast & {
  persist?: boolean
  session?: string
  directory?: string
  source?: NotificationSource
  actionRecord?: NotificationAction
  dedupeKey?: string
}

type ToastAction = {
  label: ReactNode
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
}

const copyToClipboard = async (text: string) => {
  const result = await copyTextToClipboard(text)
  if (!result.ok) {
    console.error('Failed to copy to clipboard:', result.error)
  }
}

const resolveToastDescription = (description: ExternalToast["description"]): ReactNode => {
  if (description == null) return undefined
  if (Array.isArray(description) || isValidElement(description)) return description
  const asText = String(description)
  if (description === asText) return asText
  if (description === true || description === false) return description
  const numeric = Number(description)
  if (description === numeric && Number.isFinite(numeric)) return numeric
  return undefined
}

const getToastCopyText = (message: string | ReactNode, data?: ExternalToast): string => {
  const descriptionText = flattenNotificationText(resolveToastDescription(data?.description))
  if (descriptionText.length > 0) {
    return descriptionText
  }
  return flattenNotificationText(message)
}

const toastActionLabel = (): string => (
  formatMessage(useI18nStore.getState().dictionary, 'toast.action.ok')
)

const parseToastAction = (value: ExternalToast["action"]): ToastAction | null => {
  if (value == null || Array.isArray(value)) return null
  if (!Object.prototype.hasOwnProperty.call(value, 'onClick')) return null
  // SAFETY: hasOwnProperty.call above confirmed this toast action owns onClick.
  return value as ToastAction
}

export const closeRecordedToast = (
  notificationId: string | null,
  closedByTimeout: boolean,
): void => {
  if (notificationId && !closedByTimeout) markNotificationRead(notificationId)
}

const wrapToastAction = (action: ToastAction, notificationId: string | null): ToastAction => {
  if (!notificationId) return action
  return {
    ...action,
    onClick: (event) => {
      markNotificationRead(notificationId)
      action.onClick(event)
    },
  }
}

const recordToast = (
  severity: NotificationSeverity,
  message: string | ReactNode,
  data: OpenChamberToastOptions | undefined,
): string | null => {
  if (data?.persist === false) return null
  const title = sanitizeNotificationText(message)
  const body = sanitizeNotificationText(resolveToastDescription(data?.description))
  if (!title && !body) return data?.id != null ? String(data.id) : null
  const recorded = appendNotification({
    id: data?.id != null ? String(data.id) : undefined,
    title: title || body,
    body: title ? body : '',
    severity,
    source: data?.source ?? 'toast',
    session: data?.session,
    directory: data?.directory,
    action: data?.actionRecord,
    dedupeKey: data?.dedupeKey,
  })
  return recorded?.id ?? null
}

const copyAction = (message: string | React.ReactNode, data?: ExternalToast) => ({
  label: formatMessage(useI18nStore.getState().dictionary, 'errorBoundary.actions.copy'),
  onClick: () => copyToClipboard(getToastCopyText(message, data)),
})

const DEFAULT_TOAST_DURATION_MS = 4000

export const KEEP_TOAST_REACHABLE_CLASS = "oc-toast-keep-reachable"

const withCountdown = (data?: ExternalToast): ExternalToast => {
  const duration = data?.duration ?? DEFAULT_TOAST_DURATION_MS
  if (!Number.isFinite(duration)) return { ...data }
  return {
    ...data,
    className: [data?.className, "oc-toast-timed"].filter(Boolean).join(" "),
    style: Object.assign({}, data?.style, { "--oc-toast-duration": `${duration}ms` }),
  }
}

const toastIdsByNotification = new Map<string, Set<string>>();

const registerToastId = (notificationId: string, toastId: string | number): void => {
  const key = String(toastId);
  const ids = toastIdsByNotification.get(notificationId);
  if (ids) ids.add(key);
  else toastIdsByNotification.set(notificationId, new Set([key]));
};

const forgetToastId = (notificationId: string, toastId: string | number): void => {
  const ids = toastIdsByNotification.get(notificationId);
  if (!ids) return;
  ids.delete(String(toastId));
  if (ids.size === 0) toastIdsByNotification.delete(notificationId);
};

const showRecordedToast = (
  severity: NotificationSeverity,
  show: (message: string | ReactNode, data?: ExternalToast) => string | number,
  defaultAction: (message: string | ReactNode, data?: OpenChamberToastOptions) => ToastAction,
  message: string | ReactNode,
  data?: OpenChamberToastOptions,
) => {
  const notificationId = recordToast(severity, message, data)
  let closedByTimeout = false
  const callerAction = parseToastAction(data?.action)
  const action = wrapToastAction(callerAction ?? defaultAction(message, data), notificationId)
  const toastData: ExternalToast = {
    ...data,
    action,
    onAutoClose: (toastItem) => {
      closedByTimeout = true
      if (notificationId) forgetToastId(notificationId, toastItem.id)
      data?.onAutoClose?.(toastItem)
    },
    onDismiss: (toastItem) => {
      if (notificationId) forgetToastId(notificationId, toastItem.id)
      closeRecordedToast(notificationId, closedByTimeout)
      data?.onDismiss?.(toastItem)
    },
  }
  const toastId = show(message, withCountdown(toastData))
  if (notificationId && toastId != null) registerToastId(notificationId, toastId)
  return toastId
}

type ToastWithAction = (message: string | ReactNode, data?: OpenChamberToastOptions) => string | number

type AppToast = Omit<typeof sonnerToast, 'success' | 'info' | 'error' | 'warning' | 'message'> & {
  success: ToastWithAction
  info: ToastWithAction
  error: ToastWithAction
  warning: ToastWithAction
  message: ToastWithAction
}

export const toast: AppToast = {
  ...sonnerToast,
  dismiss: (id) => {
    if (id == null) return sonnerToast.dismiss(id)
    const toastIds = toastIdsByNotification.get(String(id))
    if (!toastIds) return sonnerToast.dismiss(id)
    toastIdsByNotification.delete(String(id))
    for (const toastId of toastIds) sonnerToast.dismiss(toastId)
    return id
  },
  success: (message: string | ReactNode, data?: OpenChamberToastOptions) => showRecordedToast(
    'success',
    sonnerToast.success,
    () => ({ label: toastActionLabel(), onClick: () => {} }),
    message,
    data,
  ),
  info: (message: string | ReactNode, data?: OpenChamberToastOptions) => showRecordedToast(
    'info',
    sonnerToast.info,
    () => ({ label: toastActionLabel(), onClick: () => {} }),
    message,
    data,
  ),
  error: (message: string | ReactNode, data?: OpenChamberToastOptions) => showRecordedToast(
    'error',
    sonnerToast.error,
    copyAction,
    message,
    data,
  ),
  warning: (message: string | ReactNode, data?: OpenChamberToastOptions) => showRecordedToast(
    'warning',
    sonnerToast.warning,
    copyAction,
    message,
    data,
  ),
  message: (message: string | ReactNode, data?: OpenChamberToastOptions) => showRecordedToast(
    'info',
    sonnerToast.message,
    () => ({ label: toastActionLabel(), onClick: () => {} }),
    message,
    data,
  ),
}
