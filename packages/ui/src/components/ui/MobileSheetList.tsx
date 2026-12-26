import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export const PICKER_SECTION_HEADER_CLASS = 'typography-micro font-medium text-muted-foreground flex items-center gap-2 px-2 py-1.5';

export const PICKER_SEARCH_INPUT_CLASS = 'h-7 rounded-none bg-transparent ps-8 pe-0 typography-meta ring-0 focus:ring-0 focus-visible:ring-0';

interface MobileSheetSectionProps {
  title: string;
  hint?: string;
  children: React.ReactNode;
}

export const MobileSheetSection: React.FC<MobileSheetSectionProps> = ({ title, hint, children }) => (
  <div role="group" aria-label={title} className="pt-2 first:pt-0">
    <div className={PICKER_SECTION_HEADER_CLASS}>
      <span className="min-w-0 truncate">{title}</span>
      {hint ? <span className="ms-auto flex-shrink-0 font-normal">{hint}</span> : null}
    </div>
    {children}
  </div>
);

interface MobileSheetRowProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  icon?: IconName;
  leading?: React.ReactNode;
  meta?: React.ReactNode;
  action?: React.ReactNode;
  selected?: boolean;
  destructive?: boolean | 'confirm';
}

export const MobileSheetRow: React.FC<MobileSheetRowProps> = ({
  icon,
  leading,
  meta,
  action,
  selected,
  destructive = false,
  children,
  ...buttonProps
}) => (
  <div
    className={cn(
      'flex min-h-[31px] items-center gap-1 rounded-md [@media(pointer:coarse)]:min-h-11',
      action && 'pe-1',
      selected && 'bg-interactive-selection text-interactive-selection-foreground',
      destructive === true && 'text-[var(--error-text)]',
      destructive === 'confirm' && 'oc-control-danger bg-[var(--status-error)] text-[var(--oc-control-danger-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--status-error)_90%,var(--oc-control-danger-away))] active:bg-[color-mix(in_srgb,var(--status-error)_80%,var(--oc-control-danger-away))]',
    )}
  >
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      {...buttonProps}
      className={cn(
        'flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-md px-2 text-start typography-meta font-medium touch-manipulation transition-colors disabled:opacity-50',
        destructive !== 'confirm' && 'enabled:active:bg-interactive-hover',
        destructive !== 'confirm' && !selected && 'enabled:hover:bg-interactive-hover',
      )}
    >
      {icon ? <Icon name={icon} className={cn('size-4 flex-shrink-0', !destructive && !selected && 'text-muted-foreground')} /> : leading}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {meta ? <span className="flex-shrink-0 font-normal text-muted-foreground">{meta}</span> : null}
      {selected === undefined ? null : (
        <span aria-hidden="true" className="flex size-4 flex-shrink-0">
          {selected ? <Icon name="check" className="size-4 text-inherit" /> : null}
        </span>
      )}
    </button>
    {action}
  </div>
);

interface MobileSheetSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  actions?: React.ReactNode;
  autoFocus?: boolean;
}

export const MobileSheetSearch: React.FC<MobileSheetSearchProps> = ({ value, onChange, placeholder, actions, autoFocus }) => (
  <div className="flex items-center gap-1 border-b border-edge-muted px-2 py-1">
    <div className="relative min-w-0 flex-1">
      <Icon name="search" className="absolute inset-s-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={placeholder}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className={PICKER_SEARCH_INPUT_CLASS}
      />
    </div>
    {actions}
  </div>
);
