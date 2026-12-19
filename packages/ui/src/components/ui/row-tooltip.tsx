import React from 'react';
import { flushSync } from 'react-dom';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LINKED_EVENTS, useDelegatedTooltipAnchor, useHoverTooltipAnchor, useLinkedTrigger, type LinkedProps } from '@/hooks/useRowTooltip';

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

type DeferredTargetProps = LinkedProps & Pick<React.HTMLAttributes<HTMLElement>, 'onPointerOverCapture' | 'onFocusCapture'>;

function TriggerLink({ target, linked, ref, ...props }: LinkedProps & {
  target: HTMLElement;
  linked: React.RefObject<LinkedProps | null>;
  ref?: React.Ref<HTMLElement>;
}) {
  useLinkedTrigger(target, linked, props, ref);
  return null;
}

export function DeferredTooltip({ label, side = 'top', sideOffset = 6, children }: {
  label: React.ReactNode;
  side?: 'top' | 'bottom';
  sideOffset?: number;
  children: React.ReactElement<DeferredTargetProps>;
}) {
  const [target, setTarget] = React.useState<HTMLElement | null>(null);
  const linked = React.useRef<LinkedProps | null>(null);
  const child = children.props;

  const arm = (element: HTMLElement) => {
    if (element !== target) flushSync(() => setTarget(element));
  };
  const props: DeferredTargetProps = {
    onPointerOverCapture: (event) => {
      arm(event.currentTarget);
      child.onPointerOverCapture?.(event);
    },
    onFocusCapture: (event) => {
      arm(event.currentTarget);
      child.onFocusCapture?.(event);
    },
  };
  for (const name of LINKED_EVENTS) {
    props[name] = (event: React.SyntheticEvent) => {
      const own: React.EventHandler<React.SyntheticEvent> | undefined = child[name];
      own?.(event);
      const trigger: React.EventHandler<React.SyntheticEvent> | undefined = linked.current?.[name];
      trigger?.(event);
    };
  }

  return (
    <>
      {React.cloneElement(children, props)}
      {target ? (
        <Tooltip>
          <TooltipTrigger asChild><TriggerLink target={target} linked={linked} /></TooltipTrigger>
          <TooltipContent side={side} sideOffset={sideOffset}>{label}</TooltipContent>
        </Tooltip>
      ) : null}
    </>
  );
}
