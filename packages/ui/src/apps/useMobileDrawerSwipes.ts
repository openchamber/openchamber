import React from 'react';
import { useI18n } from '@/lib/i18n';
import { useEdgeSwipe, type DrawerDragRef } from './useEdgeSwipe';

interface MobileDrawerSwipes {
  tablet: boolean;
  covered: boolean;
  openSessions: () => void;
  openWorkspace: () => void;
}

export function useMobileDrawerSwipes(chatRef: React.RefObject<HTMLElement | null>, { tablet, covered, openSessions, openWorkspace }: MobileDrawerSwipes) {
  const { direction } = useI18n();
  const sessionsDrag: DrawerDragRef = React.useRef(null);
  const workspaceDrag: DrawerDragRef = React.useRef(null);
  const rtl = direction === 'rtl';
  useEdgeSwipe(chatRef, {
    tablet,
    enabled: tablet || !covered,
    onLeftDrag: (offset) => (rtl ? workspaceDrag : sessionsDrag).current?.(offset),
    onRightDrag: (offset) => (rtl ? sessionsDrag : workspaceDrag).current?.(offset),
    onLeftEdgeSwipe: rtl ? openWorkspace : openSessions,
    onRightEdgeSwipe: rtl ? openSessions : openWorkspace,
  });
  return { sessionsDrag, workspaceDrag };
}
