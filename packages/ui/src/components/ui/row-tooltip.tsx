import React from 'react';

import { Tooltip, TooltipContent } from '@/components/ui/tooltip';
import { useDelegatedTooltipAnchor, useHoverTooltipAnchor } from '@/hooks/useRowTooltip';

export function DelegatedTooltip({ containerRef, sideOffset = 6, className }: {
  containerRef: React.RefObject<HTMLElement | null>;
  sideOffset?: number;
  className?: string;
}) {
  const { anchor, label, close } = useDelegatedTooltipAnchor(containerRef);

  if (!anchor?.isConnected || label === null) return null;
  return (
    <Tooltip open onOpenChange={close}>
      <TooltipContent anchor={anchor} side="top" sideOffset={sideOffset} className={className}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

type HoverTargetProps = {
  onPointerEnter?: React.PointerEventHandler<HTMLElement>;
  onPointerLeave?: React.PointerEventHandler<HTMLElement>;
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  onBlur?: React.FocusEventHandler<HTMLElement>;
};

export function HoverTooltip({ label, side = 'top', sideOffset = 6, className, children }: {
  label: React.ReactNode;
  side?: 'top' | 'bottom';
  sideOffset?: number;
  className?: string;
  children: React.ReactElement<HoverTargetProps>;
}) {
  const { anchor, close, enter, focus } = useHoverTooltipAnchor();

  const child = children.props;
  const trigger = React.cloneElement(children, {
    onPointerEnter: (event: React.PointerEvent<HTMLElement>) => {
      child.onPointerEnter?.(event);
      if (event.pointerType !== 'mouse') return;
      enter(event.currentTarget);
    },
    onPointerLeave: (event: React.PointerEvent<HTMLElement>) => {
      child.onPointerLeave?.(event);
      close();
    },
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      child.onPointerDown?.(event);
      close();
    },
    onFocus: (event: React.FocusEvent<HTMLElement>) => {
      child.onFocus?.(event);
      if (event.target.matches(':focus-visible')) focus(event.currentTarget);
    },
    onBlur: (event: React.FocusEvent<HTMLElement>) => {
      child.onBlur?.(event);
      close();
    },
  });

  return (
    <>
      {trigger}
      {anchor?.isConnected ? (
        <Tooltip open onOpenChange={close}>
          <TooltipContent anchor={anchor} side={side} sideOffset={sideOffset} className={className}>{label}</TooltipContent>
        </Tooltip>
      ) : null}
    </>
  );
}
