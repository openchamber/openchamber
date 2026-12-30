import React from 'react';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/icon/Icon';
import { ButtonFeedback } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useUIStore } from '@/stores/useUIStore';
import type { IconName } from '@/components/icon/icons';
import { useSettledHeightMorphRef } from '@/lib/motion/useSizeMorph';
import { useI18n } from '@/lib/i18n';
import { shouldFoldRows, useListFold } from './listFold';
import { WorkStatusSettleKeyContext } from './settleContext';
import { useHeldHeightRef } from '@/hooks/useHeldHeightRef';
import { WorkStatusTouchContext } from './touchContext';


const TOUCH_SECTION_CLASS = 'flex flex-col [&:not(:first-child)]:mt-5';
const CARD_CLASS = 'oc-tile flex flex-col rounded-xl p-1 *:shrink-0 [&:not(:first-child)]:mt-2';

const HEADING_CLASS = 'text-[0.8125rem] font-semibold tracking-[-0.01em] text-[var(--oc-text-intermediate)]';
const TOUCH_HEADING_CLASS = 'typography-meta font-medium text-[var(--oc-text-intermediate)]';
const HEADING_HOVER_CLASS = 'group-has-[>[aria-expanded]:hover]/section:text-foreground';
const CHEVRON_CLASS = cn('shrink-0 text-muted-foreground transition-[color,transform] duration-150 motion-reduce:transition-none', HEADING_HOVER_CLASS);
const SUMMARY_CLASS = 'min-w-0 max-w-[60%] truncate text-end tabular-nums';
const TITLE_BESIDE_SUMMARY_CLASS = 'max-w-[60%] shrink-0';
const SUMMARY_DESKTOP_CLASS = 'typography-micro text-muted-foreground';
const SUMMARY_TOUCH_CLASS = 'typography-meta text-muted-foreground';

const TouchCard: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-col rounded-xl bg-foreground/[0.03] py-0.5">{children}</div>
);

const WorkStatusCard: React.FC<{
  label: string;
  sectionId?: string;
  hold?: boolean;
  children: React.ReactNode;
}> = ({ label, sectionId, hold = false, children }) => {
  const morph = useSettledHeightMorphRef(React.useContext(WorkStatusSettleKeyContext));
  const held = useHeldHeightRef(hold);
  const ref = React.useCallback((element: HTMLElement | null) => {
    morph(element);
    held(element);
  }, [held, morph]);
  return (
    <section ref={ref} aria-label={label} data-work-status-section={sectionId} className={CARD_CLASS}>
      {children}
    </section>
  );
};

export const WorkStatusSection: React.FC<{
  title: string;
  subject?: React.ReactNode;
  summary?: React.ReactNode;
  headless?: boolean;
  children: React.ReactNode;
}> = ({ title, subject, summary, headless = false, children }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  const trailing = summary ?? subject;
  const hasTrailing = trailing !== undefined && trailing !== null;
  if (!touch) {
    return (
      <WorkStatusCard label={title}>
        {headless ? null : (
          <div data-work-status-heading className="flex h-7 items-center gap-2 px-1.5">
            <h3 className={cn(HEADING_CLASS, 'min-w-0 flex-1 truncate')}>{title}</h3>
            {hasTrailing ? <span dir="auto" className={cn(SUMMARY_CLASS, SUMMARY_DESKTOP_CLASS)}>{trailing}</span> : null}
          </div>
        )}
        {children}
      </WorkStatusCard>
    );
  }
  return (
    <section className={TOUCH_SECTION_CLASS}>
      <div data-work-status-heading className="mb-1.5 flex min-h-6 items-center gap-2 px-2.5">
        <h3 className={cn(TOUCH_HEADING_CLASS, 'min-w-0 flex-1 truncate')}>
          {title}
        </h3>
        {hasTrailing ? (
          <span dir="auto" className={cn(SUMMARY_CLASS, SUMMARY_TOUCH_CLASS)}>{trailing}</span>
        ) : null}
      </div>
      <TouchCard>{children}</TouchCard>
    </section>
  );
};

export const WorkStatusCollapsibleSection: React.FC<{
  id: string;
  title: string;
  icon?: IconName;
  iconNode?: React.ReactNode;
  iconColor?: string;
  summary?: React.ReactNode;
  titleAction?: React.ReactNode;
  action?: React.ReactNode;
  actionLayout?: 'inline' | 'below';
  defaultExpanded?: boolean;
  collapsedContent?: React.ReactNode;
  hold?: boolean;
  children: React.ReactNode;
}> = ({ id, title, icon, iconNode, iconColor, summary, titleAction, action, actionLayout = 'inline', defaultExpanded = false, collapsedContent, hold = false, children }) => {
  const titleId = React.useId();
  const summaryId = React.useId();
  const stored = useUIStore(
    React.useCallback((state) => state.workStatusExpandedSections[id], [id]),
  );
  const setExpandedInStore = useUIStore((state) => state.setWorkStatusSectionExpanded);
  const touch = React.useContext(WorkStatusTouchContext);
  const expanded = stored ?? defaultExpanded;
  const hasSummary = summary !== undefined && summary !== null;
  const toggle = () => setExpandedInStore(id, !expanded);
  const touchHeld = useHeldHeightRef(touch && hold);
  if (!touch) {
    return (
      <WorkStatusCard label={title} sectionId={id} hold={hold}>
        <div data-work-status-heading className={cn('flex items-center gap-1', actionLayout === 'inline' && 'h-7')}>
          <div className="group/section relative flex min-w-0 flex-1 items-center self-stretch">
            <button
              type="button"
              aria-expanded={expanded}
              aria-labelledby={titleId}
              aria-describedby={hasSummary ? summaryId : undefined}
              onClick={toggle}
              className="oc-control-focus absolute inset-0 rounded-md"
            />
            <div className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-1 px-1.5 text-start">
              <span id={titleId} className={cn(HEADING_CLASS, 'min-w-0 truncate transition-colors', hasSummary && TITLE_BESIDE_SUMMARY_CLASS, HEADING_HOVER_CLASS)}>{title}</span>
              <Icon
                name="arrow-right-s"
                aria-hidden
                className={cn(CHEVRON_CLASS, 'size-[0.8125rem]', expanded && 'rotate-90 rtl:-rotate-90')}
              />
              {titleAction ? (
                <span className="pointer-events-auto inline-flex shrink-0 items-center">
                  {titleAction}
                </span>
              ) : null}
              <span className="flex-1" />
              {hasSummary ? (
                <span id={summaryId} dir="auto" className={cn(SUMMARY_CLASS, SUMMARY_DESKTOP_CLASS, id === 'recap' && 'basis-3/5')}>{summary}</span>
              ) : null}
            </div>
          </div>
          {actionLayout === 'inline' ? action : null}
        </div>
        {actionLayout === 'below' ? action : null}
        {expanded ? children : collapsedContent}
      </WorkStatusCard>
    );
  }
  return (
    <section ref={touchHeld} data-work-status-section={id} className={TOUCH_SECTION_CLASS}>
      <div data-work-status-heading className={cn('mb-1.5 flex min-h-9 items-center gap-1 ps-2.5')}>
        <div className="group/section relative flex min-w-0 flex-1 items-center">
          <button
            type="button"
            aria-expanded={expanded}
            aria-labelledby={titleId}
            aria-describedby={hasSummary ? summaryId : undefined}
            onClick={toggle}
            className="oc-control-focus absolute inset-0 rounded-md"
          />
          <div className="pointer-events-none relative flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md text-start">
            {iconNode ?? (icon ? (
              <Icon
                name={icon}
                className={cn('size-3.5 shrink-0', !iconColor && 'text-muted-foreground')}
                style={iconColor ? { color: iconColor } : undefined}
              />
            ) : null)}
            <span id={titleId} className={cn(TOUCH_HEADING_CLASS, 'min-w-0 truncate transition-colors', hasSummary && TITLE_BESIDE_SUMMARY_CLASS, HEADING_HOVER_CLASS)}>{title}</span>
            {titleAction ? (
              <span className="pointer-events-auto -ms-1.5 inline-flex shrink-0 items-center">
                {titleAction}
              </span>
            ) : null}
            <span className="flex-1" />
            {hasSummary ? (
              <span id={summaryId} dir="auto" className={cn(SUMMARY_CLASS, SUMMARY_TOUCH_CLASS, id === 'recap' && 'basis-3/5')}>{summary}</span>
            ) : null}
            <Icon
              name="arrow-right-s"
              aria-hidden
              className={cn(CHEVRON_CLASS, 'me-2.5 size-3.5', expanded && 'rotate-90 rtl:-rotate-90')}
            />
          </div>
        </div>
        {actionLayout === 'inline' ? action : null}
      </div>
      {actionLayout === 'below' ? action : null}
      {expanded ? <TouchCard>{children}</TouchCard> : collapsedContent ? <TouchCard>{collapsedContent}</TouchCard> : null}
    </section>
  );
};

type RowProps = {
  icon?: IconName;
  iconColor?: string;
  leading?: React.ReactNode;
  label: React.ReactNode;
  value?: React.ReactNode;
  detail?: React.ReactNode;
  muted?: boolean;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  ariaLabel?: string;
  expanded?: boolean;
  controlsId?: string;
  tooltip?: React.ReactNode;
  className?: string;
  labelDir?: 'auto' | 'ltr';
  wrapValue?: boolean;
};

export const WorkStatusRow: React.FC<RowProps> = ({
  icon,
  iconColor,
  leading,
  label,
  value,
  detail,
  muted,
  onClick,
  ariaLabel,
  expanded,
  controlsId,
  tooltip,
  className,
  labelDir,
  wrapValue = false,
}) => {
  const labelId = React.useId();
  const touch = React.useContext(WorkStatusTouchContext);
  const twoLines = detail !== undefined && detail !== null;
  const leadingNode = leading ?? (icon ? (
    <Icon
      name={icon}
      className={cn('size-[0.8125rem] shrink-0', !iconColor && 'text-muted-foreground')}
      style={iconColor ? { color: iconColor } : undefined}
    />
  ) : null);
  const leadingSlot = touch && leadingNode ? (
    <span className="flex size-5 shrink-0 items-center justify-center [&>span]:size-5 [&_svg]:size-4">{leadingNode}</span>
  ) : leadingNode;
  const firstLine = (
    <>
      <span id={labelId} dir={labelDir} className={cn('min-w-0 truncate', wrapValue ? 'flex-auto' : 'flex-1', labelDir && 'oc-ui-start-align', touch ? 'typography-ui-label' : 'typography-meta', muted && cn('text-muted-foreground transition-colors', onClick && 'group-hover/status-row:text-foreground'))}>
        {label}
      </span>
      {value !== undefined && value !== null ? (
        <span className={cn('flex shrink-0 items-center gap-1.5 tabular-nums text-foreground', wrapValue && 'ms-auto', touch ? 'typography-ui-label font-medium' : 'typography-meta font-medium')}>{value}</span>
      ) : null}
    </>
  );
  const body = twoLines ? (
    <>
      {leadingSlot ? <span className={cn('flex shrink-0 items-center', touch ? 'h-6' : 'h-5')}>{leadingSlot}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('flex min-w-0 items-center', touch ? 'h-6 gap-3' : 'h-5 gap-2')}>{firstLine}</span>
        <span className={cn('min-w-0 truncate text-muted-foreground', touch ? 'typography-meta' : 'text-[0.6875rem] leading-4')}>{detail}</span>
      </span>
    </>
  ) : (
    <>
      {leadingSlot}
      {firstLine}
    </>
  );

  const shared = cn(
    'flex w-full text-start text-muted-foreground',
    twoLines ? 'items-start' : 'items-center',
    touch
      ? cn('min-h-11 gap-3 rounded-xl px-2.5', twoLines && 'py-1.5')
      : cn('gap-2 rounded-md px-1.5', twoLines ? 'py-0.5' : 'min-h-6'),
    wrapValue && 'flex-wrap gap-y-0',
    className,
  );

  const row = onClick ? (
    <div className={cn(shared, 'group/status-row relative transition-colors hover:text-foreground')}>
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        aria-expanded={expanded}
        aria-controls={controlsId}
        className="oc-control-focus absolute inset-0 rounded-[inherit]"
      />
      <div className={cn('pointer-events-none relative flex min-w-0 flex-1 [&_a]:pointer-events-auto [&_button]:pointer-events-auto', twoLines ? 'items-start' : 'items-center', touch ? 'gap-3' : 'gap-2', wrapValue && 'flex-wrap gap-y-0')}>
        {body}
      </div>
    </div>
  ) : <div className={shared} tabIndex={tooltip ? 0 : undefined}>{body}</div>;

  if (!tooltip) return row;

  return (
    <HoverTooltip
      label={tooltip}
      side="top"
      sideOffset={4}
      className="max-w-[min(320px,calc(100vw-24px))] whitespace-normal break-words text-start"
    >
      {row}
    </HoverTooltip>
  );
};

const PILL_CLASS = 'px-1.5 py-px text-[0.6875rem] leading-4';
const PILL_TOUCH_CLASS = 'px-2 py-0.5 typography-micro';

type WorkStatusTone = 'default' | 'muted' | 'success' | 'error' | 'warning' | 'info';

const TONE_COLOR = {
  success: 'var(--status-success)',
  error: 'var(--status-error)',
  warning: 'var(--status-warning)',
  info: 'var(--status-info)',
} satisfies Record<Exclude<WorkStatusTone, 'default' | 'muted'>, string>;

export const WorkStatusValue: React.FC<{
  children: React.ReactNode;
  tone?: WorkStatusTone;
}> = ({ children, tone = 'default' }) => (
  <span
    dir="auto"
    className={tone === 'muted' ? 'text-muted-foreground' : undefined}
    style={tone === 'default' || tone === 'muted' ? undefined : { color: TONE_COLOR[tone] }}
  >
    {children}
  </span>
);

export const WorkStatusRowAction: React.FC<{
  children: React.ReactNode;
  onClick: () => void;
  tone?: 'default' | 'warning' | 'error' | 'info';
  disabled?: boolean;
  pending?: boolean;
  ariaLabel?: string;
}> = ({ children, onClick, tone = 'default', disabled, pending = false, ariaLabel }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  const color = tone === 'default' ? undefined : TONE_COLOR[tone];
  const button = (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled || pending}
      aria-busy={pending}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        'oc-control-focus shrink-0 rounded-full font-medium transition-colors',
        touch ? PILL_TOUCH_CLASS : PILL_CLASS,
        'bg-[color-mix(in_srgb,currentColor_12%,transparent)] enabled:hover:bg-[color-mix(in_srgb,currentColor_18%,transparent)] disabled:cursor-not-allowed disabled:opacity-50',
        !color && 'text-muted-foreground enabled:hover:text-foreground',
      )}
      style={color ? { color } : undefined}
    >
      <ButtonFeedback state={pending ? 'pending' : null}>{children}</ButtonFeedback>
    </button>
  );
  if (!ariaLabel) return button;
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>{ariaLabel}</TooltipContent>
    </Tooltip>
  );
};

export const WorkStatusPill: React.FC<{
  children: React.ReactNode;
  color?: string;
  background?: string;
}> = ({ children, color, background }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  return (
    <span
      className={cn(
        'rounded-full font-medium',
        touch ? PILL_TOUCH_CLASS : PILL_CLASS,
        !color && 'bg-[var(--interactive-hover)] text-muted-foreground',
      )}
      style={color ? { color, backgroundColor: background } : undefined}
    >
      {children}
    </span>
  );
};

export const WorkStatusCallout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  return (
    <div
      className={cn(
        'flex items-center gap-2 font-medium text-foreground',
        touch ? 'mx-1.5 my-1 rounded-lg px-2.5 py-2 typography-ui-label' : 'mx-0.5 mb-1 rounded-lg px-2 py-1.5 text-[0.8125rem]',
      )}
      style={{ backgroundColor: 'color-mix(in srgb, var(--status-warning) 8%, transparent)' }}
    >
      <Icon name="alert" className={cn('shrink-0 text-status-warning', touch ? 'size-4' : 'size-[0.8125rem]')} />
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
};

export const WorkStatusMeter: React.FC<{ percent: number; color: string; inline?: boolean }> = ({ percent, color, inline = false }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  return (
    <span
      aria-hidden={inline || undefined}
      className={cn(
        'block h-1 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] dark:bg-[color-mix(in_srgb,var(--foreground)_14%,transparent)]',
        inline ? 'min-w-8 flex-1' : touch ? 'mx-2.5 mb-2' : 'mx-1.5 mt-[3px] mb-[5px]',
      )}
    >
      <span
        className={cn('block h-full rounded-full', percent > 0 && 'min-w-1')}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: color }}
      />
    </span>
  );
};

export const WorkStatusMeterLabel: React.FC<{ label: string; percent: number; color: string }> = ({ label, percent, color }) => (
  <span className="flex min-w-0 items-center gap-2">
    <span className="shrink-0">{label}</span>
    <WorkStatusMeter inline percent={percent} color={color} />
  </span>
);

export const WorkStatusFoldRow: React.FC<{
  open: boolean;
  onToggle: () => void;
  label: string;
}> = ({ open, onToggle, label }) => {
  const { t } = useI18n();
  return (
    <WorkStatusRow
      leading={(
        <Icon
          name="arrow-down-s"
          className={cn('size-[0.8125rem] shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-180')}
        />
      )}
      muted
      label={open ? t('chat.workStatus.list.showLess') : label}
      onClick={onToggle}
      expanded={open}
    />
  );
};

export const WorkStatusRowFold: React.FC<{
  rows: React.ReactNode[];
  limit: number;
  resetKey: string | null;
  label?: (hidden: number) => string;
}> = ({ rows, limit, resetKey, label }) => {
  const { t } = useI18n();
  const [open, toggle] = useListFold(resetKey);
  const hidden = rows.length - limit;
  if (!shouldFoldRows(rows.length, limit)) return <>{rows}</>;
  return (
    <>
      {rows.slice(0, limit)}
      {open ? <div className="oc-status-reveal flex flex-col">{rows.slice(limit)}</div> : null}
      <WorkStatusFoldRow
        open={open}
        onToggle={toggle}
        label={label ? label(hidden) : t('chat.workStatus.list.showMore', { count: hidden })}
      />
    </>
  );
};

export const WorkStatusNote: React.FC<{ children: React.ReactNode; tooltip?: string }> = ({ children, tooltip }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  const note = (
    <p
      className={cn(
        'text-muted-foreground tabular-nums',
        touch ? 'mb-2 ms-[2.625rem] me-2.5 typography-meta' : 'mx-1 mb-1 text-[0.6875rem] leading-4',
        tooltip && 'truncate',
      )}
      tabIndex={tooltip ? 0 : undefined}
    >
      {children}
    </p>
  );
  if (!tooltip) return note;
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>{note}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} className="max-w-[min(320px,calc(100vw-24px))] whitespace-normal break-words text-start">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
};
