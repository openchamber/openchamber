import React from 'react';
import { isRightToLeft } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useWindowPointerRelease } from '@/hooks/useWindowPointerRelease';

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

type Drag = { pointerId: number; startX: number; startWidth: number; width: number; sign: number };

export const ResizableSidebarColumn: React.FC<{
  width: number;
  onWidthChange: (width: number) => void;
  clamp: (width: number) => number;
  defaultWidth: number;
  minWidth: number;
  minContentWidth: number;
  label: string;
  className?: string;
  children: React.ReactNode;
}> = ({ width: storedWidth, onWidthChange, clamp, defaultWidth, minWidth, minContentWidth, label, className, children }) => {
  const columnRef = React.useRef<HTMLDivElement | null>(null);
  const dragRef = React.useRef<Drag | null>(null);
  const gripRef = React.useRef<HTMLDivElement | null>(null);
  const [isResizing, setIsResizing] = React.useState(false);
  const width = clamp(storedWidth);

  const fitWidth = React.useCallback((next: number, row: HTMLElement | null): number => {
    const clamped = clamp(next);
    const available = row?.clientWidth ?? 0;
    return available > 0 ? Math.max(minWidth, Math.min(clamped, available - minContentWidth)) : clamped;
  }, [clamp, minContentWidth, minWidth]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const column = columnRef.current;
    if (!column || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const startWidth = column.getBoundingClientRect().width;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth, width: startWidth, sign: isRightToLeft(column) ? -1 : 1 };
    setIsResizing(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const column = columnRef.current;
    if (!drag || !column || drag.pointerId !== event.pointerId) return;
    const next = fitWidth(drag.startWidth + (event.clientX - drag.startX) * drag.sign, column.parentElement);
    if (next === drag.width) return;
    drag.width = next;
    column.style.width = `${next}px`;
  };

  const finishResize = React.useCallback((releasedPointerId: number | null) => {
    const drag = dragRef.current;
    if (!drag || (releasedPointerId !== null && releasedPointerId !== drag.pointerId)) return;
    if (gripRef.current?.hasPointerCapture(drag.pointerId)) gripRef.current.releasePointerCapture(drag.pointerId);
    dragRef.current = null;
    setIsResizing(false);
    if (drag.width !== drag.startWidth) onWidthChange(drag.width);
  }, [onWidthChange]);
  useWindowPointerRelease(isResizing, finishResize);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const column = columnRef.current;
    if (!column) return;
    if (event.key === 'Home' || event.key === 'End' || event.key === 'Enter') {
      event.preventDefault();
      const target = event.key === 'Home' ? minWidth : event.key === 'End' ? Number.POSITIVE_INFINITY : defaultWidth;
      onWidthChange(fitWidth(target, column.parentElement));
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const towardEnd = event.key === 'ArrowRight' ? 1 : -1;
    const direction = isRightToLeft(column) ? -towardEnd : towardEnd;
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    onWidthChange(fitWidth(column.getBoundingClientRect().width + direction * step, column.parentElement));
  };

  return (
    <div
      ref={columnRef}
      className={cn('relative flex shrink-0 flex-col min-h-0', className)}
      style={{ width: `${width}px`, maxWidth: `calc(100% - ${minContentWidth}px)`, minWidth }}
    >
      {children}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={minWidth}
        aria-valuemax={clamp(Number.POSITIVE_INFINITY)}
        className={cn(
          'absolute inset-y-0 -end-[2px] z-20 w-[5px] cursor-col-resize touch-none select-none outline-none transition-colors hover:bg-[var(--interactive-border)]/80 focus-visible:bg-[var(--interactive-focus-ring)]',
          isResizing && 'bg-[var(--interactive-border)]',
        )}
        onPointerDown={handlePointerDown}
        ref={gripRef}
        onPointerMove={handlePointerMove}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => onWidthChange(defaultWidth)}
      />
    </div>
  );
};
