import type { PermissionRequest } from '@/types/permission';
import { safetyHoldOf } from '@/lib/permissionSafetyHold';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import type { NotificationAction, NotificationSource } from '@/sync/notification-store';

export const permissionToastCopy = () => {
  const dictionary = useI18nStore.getState().dictionary;
  return {
    title: formatMessage(dictionary, 'layout.notifications.permissionNeeded'),
    actionLabel: formatMessage(dictionary, 'layout.notifications.openSession'),
    fallbackDescription: formatMessage(dictionary, 'layout.notifications.permissionFallback'),
  };
};

type PermissionToastOptions = {
  permission: PermissionRequest;
  directory: string;
  isViewed: boolean;
  pendingIds: Set<string>;
  title: string;
  actionLabel: string;
  fallbackDescription: string;
  show: (title: string, options: {
    id: string;
    description: string;
    action: { label: string; onClick: () => void };
    source: NotificationSource;
    session: string;
    directory: string;
    actionRecord: NotificationAction;
    dedupeKey: string;
  }) => void;
  openSession: (sessionId: string, directory: string, requestId: string) => void;
};

export const getPermissionToastKey = (sessionId?: string, requestId?: string) => {
  if (!sessionId || !requestId) return null;
  return `${sessionId}:${requestId}`;
};

export const showPermissionNeededToast = ({
  permission,
  directory,
  isViewed,
  pendingIds,
  title,
  actionLabel,
  fallbackDescription,
  show,
  openSession,
}: PermissionToastOptions): boolean => {
  const key = getPermissionToastKey(permission.sessionID, permission.id);
  if (isViewed || !key || pendingIds.has(key)) return false;

  pendingIds.add(key);
  const ownMessage = safetyHoldOf(permission.message) ? '' : permission.message?.trim()
  const description = ownMessage
    || permission.action.trim()
    || fallbackDescription;
  show(title, {
    id: `permission-${key}`,
    description,
    source: 'permission',
    session: permission.sessionID,
    directory,
    actionRecord: { type: 'open-session', sessionId: permission.sessionID, directory },
    dedupeKey: `permission:${key}`,
    action: {
      label: actionLabel,
      onClick: () => openSession(permission.sessionID, directory, permission.id),
    },
  });
  return true;
};
