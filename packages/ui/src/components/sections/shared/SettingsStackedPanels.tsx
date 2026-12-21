import React from 'react';
import { cn } from '@/lib/utils';

const focusFirstField = (panel: HTMLFieldSetElement | null): void => {
  panel?.querySelector<HTMLElement>('input:not([type="hidden"]):not(:disabled), textarea:not(:disabled)')?.focus();
};

export function SettingsStackedPanels<T extends string>({ active, panels, focusOnShow = false, className }: {
  active: T;
  panels: ReadonlyArray<readonly [T, React.ReactNode]>;
  focusOnShow?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('grid min-w-0', className)}>
      {panels.map(([key, panel]) => {
        const shown = key === active;
        return (
          <fieldset
            key={key}
            ref={shown && focusOnShow ? focusFirstField : undefined}
            disabled={!shown}
            inert={!shown}
            aria-hidden={!shown || undefined}
            className={cn('col-start-1 row-start-1 min-w-0', !shown && 'invisible')}
          >
            {panel}
          </fieldset>
        );
      })}
    </div>
  );
}
