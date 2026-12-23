import * as React from "react";
import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";

import { cn } from "@/lib/utils";
import {
  dropdownMenuItemClass,
  dropdownMenuPopupClass,
  dropdownMenuScrollClass,
  dropdownMenuSeparatorClass,
  dropdownMenuSubTriggerClass,
} from "./dropdown-menu.styles";
import { Icon } from "@/components/icon/Icon";
import { GlassRedrawGuard } from "./glass-redraw-guard"
import { PopupOverlayScrollbar } from "./AttachedOverlayScrollbar";
import { usePopupScrollerRef } from "./popup-scroller-ref";
import { handleDropdownNavigationKey } from "./dropdown-navigation";
import { useMenuWindowDismiss } from "./menu-window-dismiss";
import { MenuPositioner } from "./menu-positioner";
import { openContextMenuFromKeyboard } from "./contextMenuKeyboard";
import { useMenuDisabledReason } from "./menu-disabled-reason";

type GroupMenu = { id: string; open: boolean } | null;

const ContextMenuGroupContext = React.createContext<{
  menu: GroupMenu;
  setMenu: React.Dispatch<React.SetStateAction<GroupMenu>>;
} | null>(null);
const ContextMenuPopupContext = React.createContext<{
  replaced: boolean;
  release?: () => void;
}>({ replaced: false });

function ContextMenuGroup({ children }: React.PropsWithChildren) {
  const [menu, setMenu] = React.useState<GroupMenu>(null);
  const group = React.useMemo(() => ({ menu, setMenu }), [menu]);
  return <ContextMenuGroupContext.Provider value={group}>{children}</ContextMenuGroupContext.Provider>;
}

function ContextMenu({ open, defaultOpen, onOpenChange, ...props }: Omit<React.ComponentProps<typeof BaseContextMenu.Root>, "actionsRef">) {
  const menuGroup = React.useContext(ContextMenuGroupContext);
  const group = open === undefined ? menuGroup : null;
  const id = React.useId();
  const setGroupMenu = group?.setMenu;
  const groupedOpen = group ? group.menu?.id === id && group.menu.open : undefined;
  const replaced = group?.menu != null && group.menu.id !== id;
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen ?? false);
  const actionsRef = useMenuWindowDismiss(open ?? groupedOpen ?? uncontrolledOpen);

  const release = React.useCallback(() => {
    setGroupMenu?.((menu) => menu?.id === id && menu.open ? { id, open: false } : menu);
  }, [id, setGroupMenu]);

  const handleOpenChange: NonNullable<React.ComponentProps<typeof BaseContextMenu.Root>["onOpenChange"]> = (nextOpen, eventDetails) => {
    if (setGroupMenu) {
      if (nextOpen) setGroupMenu({ id, open: true });
      else release();
    } else if (open === undefined) {
      setUncontrolledOpen(nextOpen);
    }
    onOpenChange?.(nextOpen, eventDetails);
  };

  return (
    <ContextMenuPopupContext.Provider value={{ replaced, release: setGroupMenu ? release : undefined }}>
      <BaseContextMenu.Root
        {...props}
        actionsRef={actionsRef}
        defaultOpen={defaultOpen}
        open={open ?? groupedOpen}
        onOpenChange={handleOpenChange}
      />
    </ContextMenuPopupContext.Provider>
  );
}

function ContextMenuTrigger({ onKeyDown, ...props }: React.ComponentProps<typeof BaseContextMenu.Trigger>) {
  return (
    <BaseContextMenu.Trigger
      {...props}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented) openContextMenuFromKeyboard(event);
      }}
    />
  );
}

type ContentProps = {
  className?: string;
  positionerClassName?: string;
  children?: React.ReactNode;
} & Omit<React.ComponentProps<typeof BaseContextMenu.Popup>, "ref">;

function ContextMenuContent({ className, positionerClassName, children, style, onKeyDown, ...props }: ContentProps) {
  const { replaced, release } = React.useContext(ContextMenuPopupContext);
  const [popup, setPopup] = React.useState<HTMLDivElement | null>(null);
  const popupRef = React.useRef<HTMLDivElement | null>(null);
  const setPopupRef = React.useCallback((node: HTMLDivElement | null) => {
    setPopup(node);
    if (!node || !release) return;
    popupRef.current = node;
    return () => {
      popupRef.current = null;
      setPopup(null);
      queueMicrotask(() => {
        if (!popupRef.current && !node.isConnected) release();
      });
    };
  }, [release]);
  const handleKeyDown: NonNullable<React.ComponentProps<typeof BaseContextMenu.Popup>["onKeyDown"]> = (event) => {
    onKeyDown?.(event);
    handleDropdownNavigationKey(event, (navigationKey) => {
      event.currentTarget.dispatchEvent(new KeyboardEvent("keydown", {
        key: navigationKey,
        bubbles: true,
        cancelable: true,
      }));
    });
  };

  if (replaced) return null;

  return (
    <BaseContextMenu.Portal>
      <MenuPositioner className={cn("app-region-no-drag z-50", positionerClassName)}>
        <BaseContextMenu.Popup
          ref={setPopupRef}
          data-slot="dropdown-menu-content"
          style={{
            color: "var(--surface-elevated-foreground)",
            ...style,
          }}
          className={cn(dropdownMenuPopupClass, dropdownMenuScrollClass, className)}
          {...props}
          onKeyDown={handleKeyDown}
        >
          {children}
          <GlassRedrawGuard />
        </BaseContextMenu.Popup>
        <PopupOverlayScrollbar scroller={popup} />
      </MenuPositioner>
    </BaseContextMenu.Portal>
  );
}

function ContextMenuItem({ className, ...props }: Omit<React.ComponentProps<typeof BaseContextMenu.Item>, "onSelect"> & { onSelect?: never }) {
  const reason = useMenuDisabledReason();
  return <BaseContextMenu.Item className={cn(dropdownMenuItemClass, className)} {...props} disabled={Boolean(reason) || props.disabled} />;
}

function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof BaseContextMenu.Separator>) {
  return <BaseContextMenu.Separator className={cn(dropdownMenuSeparatorClass, className)} {...props} />;
}

const ContextMenuSub = BaseContextMenu.SubmenuRoot;

function ContextMenuSubTrigger({ className, children, ...props }: React.ComponentProps<typeof BaseContextMenu.SubmenuTrigger>) {
  const reason = useMenuDisabledReason();
  return (
    <BaseContextMenu.SubmenuTrigger className={cn(dropdownMenuSubTriggerClass, className)} {...props} disabled={Boolean(reason) || props.disabled}>
      {children}
      <Icon name="arrow-right-s" className="ms-auto size-3.5" />
    </BaseContextMenu.SubmenuTrigger>
  );
}

function ContextMenuSubContent({ className, children, style, ref, ...props }: React.ComponentProps<typeof BaseContextMenu.Popup>) {
  const [popup, setPopupRef] = usePopupScrollerRef(ref);
  return (
    <BaseContextMenu.Portal>
      <MenuPositioner className="app-region-no-drag z-50">
        <BaseContextMenu.Popup
          ref={setPopupRef}
          data-slot="dropdown-menu-sub-content"
          style={{
            color: "var(--surface-elevated-foreground)",
            ...style,
          }}
          className={cn(dropdownMenuPopupClass, dropdownMenuScrollClass, className)}
          {...props}
        >
          {children}
          <GlassRedrawGuard />
        </BaseContextMenu.Popup>
        <PopupOverlayScrollbar scroller={popup} />
      </MenuPositioner>
    </BaseContextMenu.Portal>
  );
}

export {
  ContextMenu,
  ContextMenuGroup,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
};
