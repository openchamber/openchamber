import * as React from "react"
import { flushSync } from "react-dom"
import { useMenuDisabledReason } from './menu-disabled-reason';
import { Menu as BaseMenu } from "@base-ui/react/menu"

import { cn } from "@/lib/utils"
import { useHeightMorphRef } from "@/lib/motion/useSizeMorph"
import { Icon } from "@/components/icon/Icon";
import { shortcutRegistry } from "@/lib/shortcuts";
import { handleDropdownNavigationKey } from "./dropdown-navigation";
import { useMenuWindowDismiss } from "./menu-window-dismiss";
import { MenuPositioner } from "./menu-positioner";
import { dropdownMenuItemClass, dropdownMenuPopupClass, dropdownMenuScrollClass, dropdownMenuSeparatorClass, dropdownMenuSubTriggerClass } from "./dropdown-menu.styles";
import { GlassRedrawGuard } from "./glass-redraw-guard"
import { PopupOverlayScrollbar } from "./AttachedOverlayScrollbar"

type AsChildProps = { asChild?: boolean };
type AsChildRenderProps = {
  render?: React.ReactElement;
  children?: React.ReactNode;
};

type DropdownPortalContextValue = {
  portalContainer: HTMLElement | null;
  collisionBoundary: Element | null;
  setPortalContainer: (container: HTMLElement | null) => void;
  setCollisionBoundary: (boundary: Element | null) => void;
};

const DropdownPortalContext = React.createContext<DropdownPortalContextValue | null>(null);

const resolveDialogContainer = (element: HTMLElement | null): HTMLElement | null => {
  if (!element) {
    return null;
  }
  return element.closest('[data-slot="dialog-content"], [role="dialog"]') as HTMLElement | null;
};

function renderFromAsChild(asChild: boolean | undefined, children: React.ReactNode) {
  if (asChild && React.isValidElement(children)) {
    return { render: children as React.ReactElement } satisfies AsChildRenderProps;
  }
  return { children };
}

type MenuRootProps = React.ComponentProps<typeof BaseMenu.Root>;

type DropdownMenuProps = Omit<MenuRootProps, "actionsRef" | "children"> & {
  disableGlobalShortcuts?: boolean;
  deferred?: boolean;
  children?: React.ReactNode;
};

type DeferredMenuValue = {
  handle: ReturnType<typeof BaseMenu.createHandle>;
  triggerId: string;
  mounted: boolean;
  arm: () => void;
  root: Omit<MenuRootProps, "children">;
};

const DeferredMenuContext = React.createContext<DeferredMenuValue | null>(null);

function DeferredMenuRoot({ root, open, children }: { root: DeferredMenuValue["root"]; open: boolean; children: React.ReactNode }) {
  const [handle] = React.useState(() => BaseMenu.createHandle());
  const triggerId = React.useId();
  const [armed, setArmed] = React.useState(false);
  if (open && !armed) setArmed(true);

  const value: DeferredMenuValue = {
    handle,
    triggerId,
    mounted: armed || open,
    root,
    arm: () => setArmed(true),
  };
  return <DeferredMenuContext.Provider value={value}>{children}</DeferredMenuContext.Provider>;
}

function DropdownMenu({
  disableGlobalShortcuts = false,
  deferred = false,
  open,
  defaultOpen,
  onOpenChange,
  children,
  ...props
}: DropdownMenuProps) {
  const [portalContainer, setPortalContainer] = React.useState<HTMLElement | null>(null);
  const [collisionBoundary, setCollisionBoundary] = React.useState<Element | null>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen ?? false);
  const isOpen = open ?? uncontrolledOpen;
  const openedOnHoverRef = React.useRef(false);
  const actionsRef = useMenuWindowDismiss(isOpen);
  const portalContextValue = React.useMemo<DropdownPortalContextValue>(() => ({
    portalContainer,
    collisionBoundary,
    setPortalContainer,
    setCollisionBoundary,
  }), [collisionBoundary, portalContainer]);

  React.useLayoutEffect(() => {
    if (!disableGlobalShortcuts || !isOpen) return;
    return shortcutRegistry.suspend();
  }, [disableGlobalShortcuts, isOpen]);

  React.useLayoutEffect(() => {
    if (!isOpen) openedOnHoverRef.current = false;
  }, [isOpen]);

  const handleOpenChange: NonNullable<React.ComponentProps<typeof BaseMenu.Root>['onOpenChange']> = (nextOpen, eventDetails) => {
    // external: https://base-ui.com/react/components/menu Controlled openings lack an opening DOM event, so hover dismissal must follow the opening reason.
    if (!nextOpen && eventDetails.reason === 'trigger-hover' && !openedOnHoverRef.current) {
      eventDetails.cancel();
      return;
    }
    onOpenChange?.(nextOpen, eventDetails);
    if (eventDetails.isCanceled) return;
    if (nextOpen) openedOnHoverRef.current = eventDetails.reason === 'trigger-hover';
    if (open === undefined) setUncontrolledOpen(nextOpen);
  };

  const root = {
    ...props,
    actionsRef,
    defaultOpen,
    open,
    onOpenChange: handleOpenChange,
  };
  return (
    <DropdownPortalContext.Provider value={portalContextValue}>
      {deferred
        ? <DeferredMenuRoot root={root} open={isOpen}>{children}</DeferredMenuRoot>
        : <BaseMenu.Root {...root}>{children}</BaseMenu.Root>}
    </DropdownPortalContext.Provider>
  )
}

function DropdownMenuTrigger({
  asChild,
  children,
  onPointerDownCapture,
  onFocusCapture,
  ...props
}: React.ComponentProps<typeof BaseMenu.Trigger> & AsChildProps) {
  const portalContext = React.useContext(DropdownPortalContext);
  const deferred = React.useContext(DeferredMenuContext);
  const syncPortalContainer = React.useCallback((target: EventTarget | null) => {
    if (!portalContext) {
      return;
    }
    const element = target instanceof HTMLElement ? target : null;
    portalContext.setPortalContainer(resolveDialogContainer(element));
    portalContext.setCollisionBoundary(element?.closest('main') ?? null);
  }, [portalContext]);

  const deferredProps: React.ComponentProps<typeof BaseMenu.Trigger> | null = deferred ? {
    handle: deferred.handle,
    id: deferred.triggerId,
    ...(deferred.mounted ? null : { "aria-expanded": false }),
    onPointerEnter: (event) => {
      deferred.arm();
      props.onPointerEnter?.(event);
    },
    onClick: (event) => {
      props.onClick?.(event);
      if (deferred.mounted) return;
      flushSync(deferred.arm);
      deferred.handle.open(deferred.triggerId);
    },
  } : null;

  const r = renderFromAsChild(asChild, children);
  return (
    <BaseMenu.Trigger
      data-slot="dropdown-menu-trigger"
      onPointerDownCapture={(event) => {
        syncPortalContainer(event.currentTarget);
        if (deferred && !deferred.mounted) flushSync(deferred.arm);
        onPointerDownCapture?.(event);
      }}
      onFocusCapture={(event) => {
        syncPortalContainer(event.currentTarget);
        deferred?.arm();
        onFocusCapture?.(event);
      }}
      {...props}
      {...deferredProps}
      {...r}
    />
  )
}

type ContentProps = {
  anchor?: React.ComponentProps<typeof BaseMenu.Positioner>["anchor"];
  sideOffset?: number;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  alignOffset?: number;
  portalToBody?: boolean;
  positionerClassName?: string;
  constrainToMain?: boolean;
  collisionAvoidance?: React.ComponentProps<typeof BaseMenu.Positioner>["collisionAvoidance"];
  style?: React.CSSProperties;
  className?: string;
  children?: React.ReactNode;
  onCloseAutoFocus?: (event: Event) => void;
} & Omit<React.ComponentProps<typeof BaseMenu.Popup>, "style" | "className" | "children">

function DropdownMenuContent({
  anchor,
  className,
  sideOffset = 4,
  align,
  side,
  alignOffset,
  portalToBody = false,
  positionerClassName,
  constrainToMain = false,
  collisionAvoidance,
  style,
  children,
  onCloseAutoFocus,
  onKeyDown,
  ref,
  ...props
}: ContentProps) {
  const portalContext = React.useContext(DropdownPortalContext);
  const deferred = React.useContext(DeferredMenuContext);
  void onCloseAutoFocus
  const morphHeight = useHeightMorphRef();
  const [popup, setPopup] = React.useState<HTMLDivElement | null>(null);
  const setPopupRef = React.useCallback((node: HTMLDivElement | null) => {
    morphHeight(node);
    setPopup(node);
    const cleanup = typeof ref === 'function' ? ref(node) : undefined;
    if (ref && typeof ref !== 'function') ref.current = node;
    return () => {
      morphHeight(null);
      setPopup(null);
      if (typeof cleanup === 'function') cleanup();
      else if (typeof ref === 'function') ref(null);
      else if (ref) ref.current = null;
    };
  }, [morphHeight, ref]);

  const handleKeyDown: NonNullable<React.ComponentProps<typeof BaseMenu.Popup>['onKeyDown']> = (event) => {
    onKeyDown?.(event);
    handleDropdownNavigationKey(event, (navigationKey) => {
      event.currentTarget.dispatchEvent(new KeyboardEvent('keydown', {
        key: navigationKey,
        bubbles: true,
        cancelable: true,
      }));
    });
  };

  const content = (
    <BaseMenu.Portal className="contents" container={portalToBody ? undefined : (typeof HTMLElement !== 'undefined' && anchor instanceof HTMLElement ? resolveDialogContainer(anchor) : portalContext?.portalContainer) || undefined}>
      <MenuPositioner
        anchor={anchor}
        sideOffset={sideOffset}
        align={align}
        side={side}
        alignOffset={alignOffset}
        collisionBoundary={constrainToMain ? portalContext?.collisionBoundary ?? undefined : undefined}
        collisionAvoidance={collisionAvoidance}
        className={cn("app-region-no-drag z-50", positionerClassName)}
      >
        <BaseMenu.Popup
          ref={setPopupRef}
          data-slot="dropdown-menu-content"
          style={{
            color: 'var(--surface-elevated-foreground)',
            ...style,
          }}
          className={cn(
            dropdownMenuPopupClass,
            dropdownMenuScrollClass,
            className
          )}
          {...props}
          onKeyDown={handleKeyDown}
        >
          {children}
          <GlassRedrawGuard />
        </BaseMenu.Popup>
        <PopupOverlayScrollbar scroller={popup} />
      </MenuPositioner>
    </BaseMenu.Portal>
  )
  if (!deferred) return content;
  if (!deferred.mounted) return null;
  return (
    <BaseMenu.Root {...deferred.root} handle={deferred.handle} triggerId={deferred.triggerId}>
      <DeferredMenuContext.Provider value={null}>{content}</DeferredMenuContext.Provider>
    </BaseMenu.Root>
  )
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  asChild,
  children,
  onSelect,
  onClick,
  ...props
}: React.ComponentProps<typeof BaseMenu.Item> & AsChildProps & {
  inset?: boolean
  variant?: "default" | "destructive"
  onSelect?: React.ComponentProps<typeof BaseMenu.Item>["onClick"]
}) {
  const r = renderFromAsChild(asChild, children);
  const handleClick: NonNullable<React.ComponentProps<typeof BaseMenu.Item>["onClick"]> = (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) onSelect?.(event);
  };
  const reason = useMenuDisabledReason();
  return (
    <BaseMenu.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        dropdownMenuItemClass,
        className
      )}
      {...props}
      onClick={handleClick}
      disabled={Boolean(reason) || props.disabled}
      {...r}
    />
  )
}

function DropdownMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof BaseMenu.RadioGroup>) {
  return <BaseMenu.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseMenu.RadioItem>) {
  return (
    <BaseMenu.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(
        "data-[highlighted]:bg-interactive-hover hover:bg-interactive-hover relative flex cursor-pointer items-start gap-2 rounded-lg py-1 ps-2 pe-8 typography-ui-label outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute inset-e-2 flex size-3.5 items-center justify-center text-foreground">
        <BaseMenu.RadioItemIndicator>
          <Icon name="check" className="size-3" />
        </BaseMenu.RadioItemIndicator>
      </span>
      {children}
    </BaseMenu.RadioItem>
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseMenu.CheckboxItem>) {
  return (
    <BaseMenu.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(
        "data-[highlighted]:bg-interactive-hover hover:bg-interactive-hover relative flex cursor-pointer items-start gap-2 rounded-lg py-1 ps-2 pe-8 typography-ui-label outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute inset-e-2 flex size-3.5 items-center justify-center text-foreground">
        <BaseMenu.CheckboxItemIndicator>
          <Icon name="check" className="size-3" />
        </BaseMenu.CheckboxItemIndicator>
      </span>
      {children}
    </BaseMenu.CheckboxItem>
  )
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<"div"> & {
  inset?: boolean
}) {
  return (
    <div
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn(
        "px-2 py-1 typography-ui-label font-medium text-muted-foreground data-[inset]:ps-8",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof BaseMenu.Separator>) {
  return (
    <BaseMenu.Separator
      data-slot="dropdown-menu-separator"
      className={cn(dropdownMenuSeparatorClass, className)}
      {...props}
    />
  )
}

function DropdownMenuSub({
  ...props
}: React.ComponentProps<typeof BaseMenu.SubmenuRoot>) {
  return <BaseMenu.SubmenuRoot {...props} />
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof BaseMenu.SubmenuTrigger> & {
  inset?: boolean
}) {
  const reason = useMenuDisabledReason();
  return (
    <BaseMenu.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        dropdownMenuSubTriggerClass,
        className
      )}
      {...props}
      disabled={Boolean(reason) || props.disabled}
    >
      {children}
      <Icon name="arrow-right-s" className="ms-auto size-3.5" />
    </BaseMenu.SubmenuTrigger>
  )
}

function DropdownMenuSubContent({
  className,
  children,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<typeof BaseMenu.Popup>, 'ref'>) {
  const portalContext = React.useContext(DropdownPortalContext);
  const [popup, setPopup] = React.useState<HTMLDivElement | null>(null);
  const handleKeyDown: NonNullable<React.ComponentProps<typeof BaseMenu.Popup>['onKeyDown']> = (event) => {
    onKeyDown?.(event);
    handleDropdownNavigationKey(event, (navigationKey) => {
      event.currentTarget.dispatchEvent(new KeyboardEvent('keydown', {
        key: navigationKey,
        bubbles: true,
        cancelable: true,
      }));
    });
  };

  return (
    <BaseMenu.Portal className="contents" container={portalContext?.portalContainer || undefined}>
      <MenuPositioner className="z-50">
        <BaseMenu.Popup
          ref={setPopup}
          data-slot="dropdown-menu-sub-content"
          style={{
            color: 'var(--surface-elevated-foreground)',
          }}
          className={cn(
            dropdownMenuPopupClass,
            dropdownMenuScrollClass,
            className
          )}
          {...props}
          onKeyDown={handleKeyDown}
        >
          {children}
          <GlassRedrawGuard />
        </BaseMenu.Popup>
        <PopupOverlayScrollbar scroller={popup} />
      </MenuPositioner>
    </BaseMenu.Portal>
  )
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
