import React from 'react';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { swallowGestureClick } from '@/lib/swallowGestureClick';

const isTouchEvent = (event: Event): boolean =>
  event.type.startsWith('touch') || ('pointerType' in event && event.pointerType === 'touch');

export const MobileRowMenu: React.FC<{
  disabled?: boolean;
  menu: React.ReactNode;
  children: React.ReactNode;
}> = ({ disabled = false, menu, children }) => (
  <ContextMenu
    disabled={disabled}
    onOpenChange={(open, details) => {
      if (open && isTouchEvent(details.event)) swallowGestureClick({ mousePress: true });
    }}
  >
    <ContextMenuTrigger render={<div />}>{children}</ContextMenuTrigger>
    <ContextMenuContent>{menu}</ContextMenuContent>
  </ContextMenu>
);
