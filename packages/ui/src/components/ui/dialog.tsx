import * as React from "react"
import { Dialog as BaseDialog } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"
import { useI18n } from '@/lib/i18n'
import { Icon } from "@/components/icon/Icon";
import { PopupOverlayScrollbar } from "@/components/ui/AttachedOverlayScrollbar";
import { DockedPanelSurfaceContext } from "@/hooks/usePageColors";
import { useDeviceInfo, useTabletLayout } from "@/lib/device";
import { OverlayContainerContext } from "./overlay-container";

let openDialogCount = 0;

type AsChildProps = { asChild?: boolean };
type AsChildRenderProps = {
  render?: React.ReactElement;
  children?: React.ReactNode;
};

function renderFromAsChild(asChild: boolean | undefined, children: React.ReactNode) {
  if (asChild && React.isValidElement(children)) {
    return { render: children as React.ReactElement } satisfies AsChildRenderProps;
  }
  return { children };
}

function Dialog({
  ...props
}: React.ComponentProps<typeof BaseDialog.Root>) {
  return <BaseDialog.Root {...props} />
}

function DialogTrigger({
  asChild,
  children,
  ...props
}: React.ComponentProps<typeof BaseDialog.Trigger> & AsChildProps) {
  const r = renderFromAsChild(asChild, children);
  return <BaseDialog.Trigger data-slot="dialog-trigger" {...props} {...r} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof BaseDialog.Portal>) {
  const container = React.useContext(OverlayContainerContext)
  return <BaseDialog.Portal container={container ?? undefined} {...props} />
}

const DialogOverlay = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof BaseDialog.Backdrop>
>(({ className, ...props }, ref) => {
  React.useEffect(() => {
    openDialogCount += 1;
    document.documentElement.classList.add('oc-dialog-open');
    return () => {
      openDialogCount = Math.max(0, openDialogCount - 1);
      if (openDialogCount === 0) {
        document.documentElement.classList.remove('oc-dialog-open');
      }
    };
  }, []);

  return (
    <BaseDialog.Backdrop
      ref={ref as React.Ref<HTMLDivElement>}
      data-slot="dialog-overlay"
      className={cn(
        "oc-glass-backdrop fixed inset-0 z-50 bg-surface-overlay/60",
        "transition-opacity duration-[var(--oc-motion-popup-duration)] ease-out data-[ending-style]:duration-[var(--oc-motion-popup-exit-duration)] motion-reduce:transition-none",
        "data-[starting-style]:opacity-0 data-[ending-style]:opacity-0",
        className
      )}
      {...props}
    />
  )
});
DialogOverlay.displayName = "DialogOverlay";

type DialogContentProps = Omit<React.ComponentProps<typeof BaseDialog.Popup>, "children"> & {
  showCloseButton?: boolean
  backdropProps?: React.ComponentProps<typeof DialogOverlay>
  layerClassName?: string
  fullWindow?: boolean
  children?: React.ReactNode
}

const TEXT_ENTRY_SELECTOR = [
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="hidden"]):not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
].join(', ')

function DialogContent({
  className,
  children,
  showCloseButton = true,
  backdropProps,
  layerClassName,
  fullWindow = false,
  ref,
  initialFocus,
  ...props
}: DialogContentProps) {
  const { t } = useI18n()
  const { isMobile } = useDeviceInfo()
  const { enabled: tabletLayout } = useTabletLayout()
  const heldToTop = layerClassName?.includes('items-start') ?? false
  const bottomSheet = isMobile && !tabletLayout && !heldToTop
  const popupRef = React.useRef<HTMLDivElement | null>(null)
  const [popup, setPopup] = React.useState<HTMLDivElement | null>(null)
  const setPopupRef = React.useCallback((node: HTMLDivElement | null) => {
    popupRef.current = node
    setPopup(node)
    if (typeof ref === "function") ref(node)
    else if (ref) ref.current = node
  }, [ref])
  const defaultInitialFocus = React.useCallback(() => {
    const popup = popupRef.current
    if (!popup || popup.contains(document.activeElement)) return true
    return [...popup.querySelectorAll<HTMLElement>(TEXT_ENTRY_SELECTOR)].find((field) => !field.closest('[inert], fieldset:disabled')) ?? popup
  }, [])

  return (
    <DialogPortal>
      <DialogOverlay className="rounded-none" {...backdropProps} />
      <div data-slot="dialog-layer" data-sheet={bottomSheet ? '' : undefined} data-keyboard-rider={heldToTop ? undefined : bottomSheet ? '1' : '0.5'} className={cn("oc-keyboard-inset-surface fixed inset-0 z-50 flex items-center justify-center pointer-events-none p-4", layerClassName)}>
        <BaseDialog.Popup
          ref={setPopupRef}
          initialFocus={initialFocus ?? defaultInitialFocus}
          data-slot="dialog-content"
          data-state-slot="dialog"
          className={cn(
            "relative pointer-events-auto outline-none flex flex-col w-full max-w-lg max-h-full gap-4 p-5 oc-modal-shadow overflow-y-auto overlay-scrollbar-target origin-center",
            "bg-background",
            !fullWindow && "oc-window-corners pwa-dialog-content forced-colors:border",
            "transition-[opacity,scale,filter] duration-[var(--oc-motion-popup-duration)] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-none",
            "data-[ending-style]:duration-[var(--oc-motion-popup-exit-duration)] data-[ending-style]:ease-out",
            "data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98]",
            "data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.98]",
            "data-[nested-dialog-open]:brightness-[0.55] dark:data-[nested-dialog-open]:brightness-[0.4]",
            className
          )}
          {...props}
        >
        <DockedPanelSurfaceContext.Provider value={false}>{children}</DockedPanelSurfaceContext.Provider>
        {showCloseButton && (
          <BaseDialog.Close
            data-slot="dialog-close"
            className="oc-control-focus absolute top-3 inset-e-3 z-10 inline-flex size-7 items-center justify-center rounded-md transition-colors disabled:pointer-events-none text-muted-foreground hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <Icon name="close"/>
            <span className="sr-only">{t('dialog.common.actions.close')}</span>
          </BaseDialog.Close>
        )}
        </BaseDialog.Popup>
        <PopupOverlayScrollbar scroller={popup} />
      </div>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex shrink-0 flex-col gap-1.5 text-center sm:text-start", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 bottom-safe-area sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      data-slot="dialog-title"
      className={cn("typography-ui-section leading-tight font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof BaseDialog.Description>) {
  return (
    <BaseDialog.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground typography-ui-label", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
}
