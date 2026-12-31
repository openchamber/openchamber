import React from 'react';
import { ContextMenu } from '@base-ui/react/context-menu';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { dropdownMenuPopupClass, dropdownMenuScrollClass, dropdownMenuSeparatorClass } from '@/components/ui/dropdown-menu.styles';
import { PopupOverlayScrollbar } from '@/components/ui/AttachedOverlayScrollbar';
import { MenuPositioner } from '@/components/ui/menu-positioner';
import { usePopupScrollerRef } from '@/components/ui/popup-scroller-ref';
import { ContextMenuItem, ContextMenuSubTrigger } from '@/components/ui/context-menu';
import { cn } from '@/lib/utils';

export type SessionMenuSlots = {
  Item: React.ElementType;
  Separator: React.ElementType;
  Sub: React.ElementType;
  SubTrigger: React.ElementType;
  SubContent: React.ElementType;
};

export const dropdownSessionMenuSlots: SessionMenuSlots = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
};

export const contextSessionMenuSlots: SessionMenuSlots = {
  Item: ContextMenuItem,
  Separator: ({ className, ...props }: React.ComponentProps<typeof ContextMenu.Separator>) => (
    <ContextMenu.Separator className={cn(dropdownMenuSeparatorClass, className)} {...props} />
  ),
  Sub: ContextMenu.SubmenuRoot,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: function ContextSubContent({ className, children, ref, ...props }: React.ComponentProps<typeof ContextMenu.Popup>) {
    const [popup, setPopupRef] = usePopupScrollerRef(ref);
    return (
      <ContextMenu.Portal>
        <MenuPositioner className="app-region-no-drag z-50">
          <ContextMenu.Popup
            ref={setPopupRef}
            data-slot="dropdown-menu-sub-content"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              color: 'var(--surface-elevated-foreground)',
            }}
            className={cn(dropdownMenuPopupClass, dropdownMenuScrollClass, className)}
            {...props}
          >
            {children}
          </ContextMenu.Popup>
          <PopupOverlayScrollbar scroller={popup} />
        </MenuPositioner>
      </ContextMenu.Portal>
    );
  },
};
