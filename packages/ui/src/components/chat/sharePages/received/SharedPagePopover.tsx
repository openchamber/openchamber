import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { Icon } from '@/components/icon/Icon';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { useHeightMorphRef } from '@/lib/motion/useSizeMorph';
import { cn } from '@/lib/utils';
import { useSharedPageAnchor } from '@/hooks/useSharedPageAnchor';

export function SharedPagePopover({ formRef, link, title, onClose, children }: {
  formRef: React.RefObject<HTMLFormElement | null>;
  link: string;
  title: string;
  onClose: (restoreFocus: boolean) => void;
  children: React.ReactNode;
}) {
  const anchor = useSharedPageAnchor(formRef, link);
  const [boundary, setBoundary] = React.useState<HTMLDivElement | null>(null);
  const morph = useHeightMorphRef();

  return (
    <Popover.Root open onOpenChange={(open, details) => {
      if (!open) onClose(details.reason === 'escape-key');
    }}>
      <Popover.Portal>
        <div ref={setBoundary} className="oc-keyboard-inset-surface oc-keyboard-inset-snap pointer-events-none fixed inset-0" />
        {anchor && boundary ? (
          <Popover.Positioner anchor={anchor} collisionBoundary={boundary} collisionPadding={8} side="top" sideOffset={8} className="z-[120]">
            <Popover.Popup ref={morph} data-component="shared-page-chip" initialFocus={false} finalFocus={false}
              onKeyDown={(event) => { if (event.key === 'Enter') event.stopPropagation(); }}
              className={cn(dropdownMenuPopupClass, 'flex w-72 max-w-[calc(100vw-1rem)] flex-col gap-2 overflow-y-auto p-3 typography-meta')}>
              <GlassRedrawGuard />
              <Popover.Title className="flex min-w-0 items-center gap-1.5 typography-ui-label">
                <Icon name="pages" className="size-4 shrink-0 text-muted-foreground" />
                <span dir="auto" className="min-w-0 [overflow-wrap:anywhere] oc-ui-start-align">{title}</span>
              </Popover.Title>
              {children}
            </Popover.Popup>
          </Popover.Positioner>
        ) : null}
      </Popover.Portal>
    </Popover.Root>
  );
}
