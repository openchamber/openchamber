import { isChatActionUnavailable } from '@/components/connection/connectionRecovery';
import React from 'react';
import { ActivityDisclosure } from './composer/ui/activityDisclosure';
import type { PermissionReply, PermissionRequest } from '@/types/permission';
import { useChatColumnActions } from './chatColumnSession';
import * as sessionActions from '@/sync/session-actions';
import { canSavePermission } from './permissionSummary';
import { eventMatchesShortcut, getEffectiveShortcutCombo, type ShortcutActionId } from '@/lib/shortcuts';
import { useUIStore } from '@/stores/useUIStore';

type ColumnKind = 'main' | 'pinned';

const activePermissionCards: Array<{
  id: string;
  sessionId: string;
  column: ColumnKind;
  actionsRef: React.RefObject<HTMLDivElement | null>;
}> = [];

const columnOfEvent = (event: KeyboardEvent): ColumnKind => (
  event.target instanceof Element && event.target.closest('[data-chat-column="pinned"]') ? 'pinned' : 'main'
);

export const permissionShortcutReply = (
  event: KeyboardEvent,
  canSave: boolean,
  overrides?: Record<string, string>,
): PermissionReply | null => {
  const pressed = (actionId: ShortcutActionId) => (
    eventMatchesShortcut(event, getEffectiveShortcutCombo(actionId, overrides))
  );
  if (pressed('permission_allow_once')) return 'once';
  if (pressed('permission_deny')) return 'reject';
  return canSave && pressed('permission_allow_always') ? 'always' : null;
};

export const usePermissionResponse = (
  permission: PermissionRequest,
  onResponse?: (response: PermissionReply) => void,
) => {
  const column: ColumnKind = useChatColumnActions().pinned ? 'pinned' : 'main';
  const [responding, setResponding] = React.useState<PermissionReply | null>(null);
  const [hasResponded, setHasResponded] = React.useState(false);
  const [denyReason, setDenyReason] = React.useState('');
  const actionsRef = React.useRef<HTMLDivElement>(null);
  const disclosure = React.useContext(ActivityDisclosure);
  const hidden = disclosure && (!disclosure.open || !disclosure.expanded);
  const respondToPermission = sessionActions.respondToPermission;
  const canSave = canSavePermission(permission.save);

  const respond = React.useCallback(async (response: PermissionReply) => {
    if (isChatActionUnavailable()) return;
    setResponding(response);
    try {
      await respondToPermission(permission.sessionID, permission.id, response, undefined, response === 'reject' ? denyReason : undefined);
      setDenyReason('');
      setHasResponded(true);
      onResponse?.(response);
    } catch (error) {
      console.error('[PermissionCard] Failed to respond to permission:', error);
    } finally {
      setResponding(null);
    }
  }, [denyReason, onResponse, permission.id, permission.sessionID, respondToPermission]);

  const respondRef = React.useRef(respond);
  respondRef.current = respond;

  React.useEffect(() => {
    if (hasResponded) return;
    const card = { id: permission.id, sessionId: permission.sessionID, column, actionsRef };
    activePermissionCards.push(card);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (useUIStore.getState().isOverviewOpen) return;
      if (event.target instanceof Element && event.target.matches('[data-permission-deny-reason]')) return;
      const target = columnOfEvent(event);
      let owner: typeof card | undefined;
      let focused: typeof card | undefined;
      for (const entry of activePermissionCards) {
        if (entry.column !== target) continue;
        owner = entry;
        if (event.target instanceof Node && entry.actionsRef.current?.contains(event.target)) focused = entry;
      }
      if (focused && owner && focused.id === owner.id && focused.sessionId === owner.sessionId) owner = focused;
      if (owner !== card || hidden) return;
      if (isChatActionUnavailable()) return;
      const response = permissionShortcutReply(event, canSave, useUIStore.getState().shortcutOverrides);
      if (!response || document.querySelector('[data-overview-page]')) return;
      event.preventDefault();
      event.stopPropagation();
      void respondRef.current(response);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const index = activePermissionCards.lastIndexOf(card);
      if (index !== -1) activePermissionCards.splice(index, 1);
    };
  }, [canSave, column, hasResponded, permission.id, permission.sessionID, hidden]);

  return { isResponding: responding !== null, responding, hasResponded, respond, denyReason, setDenyReason, actionsRef };
};
