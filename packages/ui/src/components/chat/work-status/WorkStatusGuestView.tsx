import React from 'react';
import type {
  GuestStatusAction,
  GuestStatusActionEvent,
  GuestStatusChartUnit,
  GuestStatusChip,
  GuestStatusContent,
  GuestStatusRow,
  GuestStatusTone,
  GuestStatusView,
} from '@openchamber/sdk';

import { Icon } from '@/components/icon/Icon';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button, ButtonFeedback } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toast';
import { useShowTrackerItem } from '@/components/sourceBoard/openTrackerItem';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isGuestIconName } from '@/lib/guests/icon';
import { machineGuestService } from '@/lib/guests/machine-client';
import { openGuestLink, openMachineUrl } from '@/lib/guests/open-url';
import { proxyGuestServiceRequest } from '@/lib/guests/service';
import {
  createGuestStatusViewReader,
  postGuestStatusAction,
  startStatusViewPolling,
  type GuestStatusServiceCall,
  type GuestStatusViewFailure,
  type StatusViewPoller,
} from '@/lib/guests/status-view';
import type { GuestStatusControlBinding } from '@/lib/guests/status-controls';
import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { WorkStatusPill } from './WorkStatusPrimitives';
import { TOUCH_CONTROL_CLASS, WorkStatusTouchContext } from './touchContext';

const TONE_COLOR = {
  default: undefined,
  muted: 'var(--surface-muted-foreground)',
  accent: 'var(--primary)',
  success: 'var(--status-success)',
  warning: 'var(--status-warning)',
  error: 'var(--status-error)',
  info: 'var(--status-info)',
} satisfies Record<GuestStatusTone, string | undefined>;

const strokeColor = (tone: GuestStatusTone | undefined): string => TONE_COLOR[tone ?? 'accent'] ?? 'var(--surface-foreground)';

const toneStyle = (tone: GuestStatusTone | undefined): React.CSSProperties | undefined => {
  const color = tone ? TONE_COLOR[tone] : undefined;
  return color ? { color } : undefined;
};

const pillStyle = (tone: GuestStatusTone | undefined) => {
  const color = tone ? TONE_COLOR[tone] : undefined;
  return color && tone !== 'muted' ? { color, background: `color-mix(in srgb, ${color} 18%, transparent)` } : {};
};

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

const formatNumber = (value: number, digits: number): string => new Intl.NumberFormat(getCurrentIntlLocale(), {
  minimumFractionDigits: digits,
  maximumFractionDigits: digits,
}).format(value);

const formatPoint = (value: number, unit: GuestStatusChartUnit | undefined): string => {
  if (unit === 'percent') return `${formatNumber(value, value < 10 ? 1 : 0)}%`;
  if (unit === 'bytes') {
    let size = value;
    let index = 0;
    while (size >= 1024 && index < BYTE_UNITS.length - 1) {
      size /= 1024;
      index += 1;
    }
    return `${formatNumber(size, index === 0 ? 0 : 1)} ${BYTE_UNITS[index]}`;
  }
  return new Intl.NumberFormat(getCurrentIntlLocale(), { maximumFractionDigits: 1 }).format(value);
};


type ViewState = { view: GuestStatusView | null; failure: GuestStatusViewFailure | null };
type SummaryListener = (summary: GuestStatusView['summary']) => void;

const EMPTY_STATE: ViewState = { view: null, failure: null };

const useGuestStatusView = (
  guestId: string,
  path: string,
  interval: number,
  directory: string | null,
  sessionId: string | null,
  locale: string,
  send: GuestStatusServiceCall,
  onSummary?: SummaryListener,
) => {
  const [state, setState] = React.useState<ViewState>(EMPTY_STATE);
  const pollerRef = React.useRef<StatusViewPoller | null>(null);
  React.useEffect(() => {
    const poller = startStatusViewPolling({
      read: createGuestStatusViewReader(guestId, path, { directory, sessionId, locale }, send),
      interval,
      onRead: (result) => {
        if (result.ok) onSummary?.(result.view.summary);
        setState((current) => {
          if (result.ok) return current.view === result.view && current.failure === null ? current : { view: result.view, failure: null };
          return current.failure === result.failure ? current : { view: current.view, failure: result.failure };
        });
      },
    });
    pollerRef.current = poller;
    return () => {
      poller.stop();
      pollerRef.current = null;
    };
  }, [directory, guestId, interval, locale, onSummary, path, send, sessionId]);
  const refresh = React.useCallback(() => pollerRef.current?.refresh() ?? Promise.resolve(), []);
  return { ...state, refresh };
};

type ActionState = {
  busy: ReadonlySet<string>;
  chosen: ReadonlyMap<string, string>;
  act: (event: GuestStatusActionEvent) => void;
  openUrl: (url: string) => void;
};

const ActionContext = React.createContext<ActionState | null>(null);

const useActions = (): ActionState => {
  const actions = React.useContext(ActionContext);
  if (!actions) throw new Error('Status view controls render inside GuestStatusViewBody');
  return actions;
};


const Bar: React.FC<{ value: number; tone?: GuestStatusTone }> = ({ value, tone }) => {
  const { direction } = useI18n();
  const missing = 100 - Math.max(0, Math.min(100, value));
  return (
    <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--chat-divider)]">
      <div
        className="h-full rounded-full"
        style={{ transform: `translateX(${direction === 'rtl' ? missing : -missing}%)`, backgroundColor: strokeColor(tone) }}
      />
    </div>
  );
};

const CHART_WIDTH = 100;
const CHART_HEIGHT = 16;

const Chart: React.FC<Extract<GuestStatusContent, { kind: 'chart' }>> = ({ values, max, tone, unit, step }) => {
  const { t } = useI18n();
  const [hovered, setHovered] = React.useState<number | null>(null);
  const top = max ?? Math.max(1, ...values);
  const color = strokeColor(tone);
  const x = (index: number) => (values.length < 2 ? CHART_WIDTH : (index / (values.length - 1)) * CHART_WIDTH);
  const y = (value: number) => CHART_HEIGHT - 1 - (Math.min(value, top) / top) * (CHART_HEIGHT - 2);
  const line = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(2)} ${y(value).toFixed(2)}`).join(' ');
  const point = hovered === null ? undefined : values[hovered];
  const ago = hovered === null ? 0 : Math.round((values.length - 1 - hovered) * (step ?? 0));
  const label = point === undefined
    ? null
    : ago === 0
      ? t('chat.workStatus.guestView.pointNow', { value: formatPoint(point, unit) })
      : t('chat.workStatus.guestView.pointAgo', { value: formatPoint(point, unit), seconds: String(ago) });
  return (
    <Tooltip open={label !== null}>
      <TooltipTrigger asChild>
        <div
          dir="ltr"
          className="h-4 min-w-0 flex-1"
          onPointerMove={(event) => {
            if (values.length === 0) return;
            const box = event.currentTarget.getBoundingClientRect();
            const share = box.width > 0 ? (event.clientX - box.left) / box.width : 1;
            setHovered(Math.max(0, Math.min(values.length - 1, Math.round(share * (values.length - 1)))));
          }}
          onPointerLeave={() => setHovered(null)}
        >
          <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none" className="size-full overflow-visible" aria-hidden="true">
            {values.length > 0 ? (
              <>
                <path d={`${line} L${CHART_WIDTH} ${CHART_HEIGHT} L${x(0).toFixed(2)} ${CHART_HEIGHT} Z`} fill={`color-mix(in srgb, ${color} 18%, transparent)`} />
                <path d={line} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </>
            ) : null}
          </svg>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <span dir="auto" className="tabular-nums">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
};

const Chip: React.FC<{ chip: GuestStatusChip }> = ({ chip }) => {
  const { openUrl } = useActions();
  const className = 'shrink-0 rounded-full px-1.5 py-px text-[0.6875rem] font-medium leading-4 tabular-nums';
  const fallback = !chip.tone || chip.tone === 'default' || chip.tone === 'muted';
  if (!chip.url) {
    return <span dir="auto" className={cn(className, fallback && 'bg-[var(--interactive-hover)] text-muted-foreground')} style={pillStyle(chip.tone)}>{chip.label}</span>;
  }
  const url = chip.url;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => openUrl(url)}
          dir="auto"
          className={cn(className, 'oc-control-focus bg-[color-mix(in_srgb,currentColor_12%,transparent)] transition-colors hover:bg-[color-mix(in_srgb,currentColor_18%,transparent)]', fallback && 'text-muted-foreground hover:text-foreground')}
          style={fallback ? undefined : toneStyle(chip.tone)}
        >
          {chip.label}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} dir="ltr">{url}</TooltipContent>
    </Tooltip>
  );
};

const Segmented: React.FC<Extract<GuestStatusContent, { kind: 'segmented' }>> = ({ id, label, value, options, disabled }) => {
  const { busy, chosen, act } = useActions();
  const touch = React.useContext(WorkStatusTouchContext);
  const current = chosen.get(id) ?? value;
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-1 items-center gap-1">
      {options.map((option) => (
        <Button
          key={option.value}
          variant="chip"
          size="xs"
          aria-pressed={option.value === current}
          disabled={disabled || busy.has(id)}
          onClick={() => { if (option.value !== current) act({ id, value: option.value }); }}
          className={touch ? TOUCH_CONTROL_CLASS : undefined}
          dir="auto"
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
};

const Content: React.FC<{ content: GuestStatusContent }> = ({ content }) => {
  switch (content.kind) {
    case 'bar':
      return <Bar value={content.value} tone={content.tone} />;
    case 'chart':
      return <Chart {...content} />;
    case 'chips':
      return <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{content.chips.map((chip) => <Chip key={chip.id} chip={chip} />)}</div>;
    case 'text':
      return <span dir="auto" className="min-w-0 flex-1 truncate" style={toneStyle(content.tone)}>{content.text}</span>;
    case 'segmented':
      return <Segmented {...content} />;
  }
};


const CONFIRM_MS = 4_000;

const ActionButton: React.FC<Extract<GuestStatusAction, { kind: 'button' }>> = ({ id, label, variant, confirm, disabled }) => {
  const { busy, act } = useActions();
  const touch = React.useContext(WorkStatusTouchContext);
  const [armed, setArmed] = React.useState(false);
  React.useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            variant={variant === 'outline' ? 'outline' : variant === 'destructive' ? (armed ? 'destructive-confirm' : 'destructive') : 'ghost'}
            size="xs"
            disabled={disabled || busy.has(id)}
            aria-busy={busy.has(id) || undefined}
            onClick={() => {
              if (confirm && !armed) {
                setArmed(true);
                return;
              }
              setArmed(false);
              act({ id });
            }}
            className={cn('max-w-[8rem]', touch && TOUCH_CONTROL_CLASS)}
          >
            <ButtonFeedback state={busy.has(id) ? 'pending' : null}>
              <span
                dir="auto"
                data-other-label={confirm ? (armed ? label : confirm) : undefined}
                className={cn('min-w-0', confirm && 'grid after:invisible after:h-0 after:overflow-hidden after:content-[attr(data-other-label)]')}
              >
                <span className="truncate">{armed && confirm ? confirm : label}</span>
              </span>
            </ButtonFeedback>
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} dir="auto">{armed && confirm ? confirm : label}</TooltipContent>
    </Tooltip>
  );
};

const ActionSwitch: React.FC<Extract<GuestStatusAction, { kind: 'switch' }>> = ({ id, label, checked, disabled }) => {
  const { busy, chosen, act } = useActions();
  const choice = chosen.get(id);
  const current = choice === undefined ? checked : choice === 'on';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Switch
            aria-label={label}
            checked={current}
            disabled={disabled || busy.has(id)}
            loading={busy.has(id)}
            onCheckedChange={(next) => act({ id, value: next ? 'on' : 'off' })}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>
    </Tooltip>
  );
};

const ActionSelect: React.FC<Extract<GuestStatusAction, { kind: 'select' }>> = ({ id, label, value, options, disabled }) => {
  const { busy, chosen, act } = useActions();
  const touch = React.useContext(WorkStatusTouchContext);
  const current = chosen.get(id) ?? value;
  const selected = options.find((option) => option.value === current);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="xs" aria-label={`${label}: ${selected?.label ?? current}`} disabled={disabled || busy.has(id)} className={cn('max-w-[8rem] gap-1', touch && TOUCH_CONTROL_CLASS)}>
                <span dir="auto" className="min-w-0 truncate">{selected?.label ?? current}</span>
                <Icon name="arrow-down-s" className="size-3 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent data-work-status-popup align="end" className="min-w-32">
        <DropdownMenuRadioGroup value={current} onValueChange={(next) => { if (next !== current) act({ id, value: next }); }}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <span dir="auto" className="truncate">{option.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const Action: React.FC<{ action: GuestStatusAction }> = ({ action }) => {
  switch (action.kind) {
    case 'button':
      return <ActionButton {...action} />;
    case 'switch':
      return <ActionSwitch {...action} />;
    case 'select':
      return <ActionSelect {...action} />;
  }
};


const NOTE_TONE = {
  info: { color: 'var(--status-info)', background: 'var(--status-info-background)' },
  warning: { color: 'var(--status-warning)', background: 'var(--status-warning-background)' },
  error: { color: 'var(--status-error)', background: 'var(--status-error-background)' },
} satisfies Record<'info' | 'warning' | 'error', { color: string; background: string }>;

const Note: React.FC<{ text: string; tone?: 'muted' | 'info' | 'warning' | 'error' }> = ({ text, tone = 'muted' }) => (
  tone === 'muted'
    ? <p dir="auto" className="px-1 py-1 text-xs text-muted-foreground">{text}</p>
    : <p dir="auto" className="mx-1 mb-1 rounded-md px-2 py-1.5 text-xs" style={{ color: NOTE_TONE[tone].color, backgroundColor: NOTE_TONE[tone].background }}>{text}</p>
);

const RowTooltip: React.FC<{ text: string; children: React.ReactElement }> = ({ text, children }) => (
  <Tooltip delayDuration={300}>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="top" sideOffset={4} dir="auto" className="max-w-[min(320px,calc(100vw-24px))] whitespace-normal break-words text-start">
      {text}
    </TooltipContent>
  </Tooltip>
);

const Line: React.FC<{ row: Extract<GuestStatusRow, { kind: 'line' }> }> = ({ row }) => {
  const touch = React.useContext(WorkStatusTouchContext);
  const icon = row.icon && isGuestIconName(row.icon) ? row.icon : null;
  const labelTooltip = row.tooltip && row.content?.kind === 'chart' ? row.tooltip : null;
  const rowTooltip = labelTooltip ? null : row.tooltip ?? null;
  const label = (
    <span dir="auto" tabIndex={labelTooltip ? 0 : undefined} className={cn('min-w-0 truncate', row.content ? 'w-24 shrink-0' : 'flex-1')}>{row.label}</span>
  );
  const body = (
    <div className={cn('flex min-h-7 w-full items-center gap-2 rounded-md text-start text-[0.8125rem] text-muted-foreground', touch ? 'px-2.5' : 'px-1')} tabIndex={rowTooltip ? 0 : undefined}>
      {row.dot ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: strokeColor(row.dot) }} /> : null}
      {icon ? <Icon name={icon} className="size-[0.8125rem] shrink-0 text-muted-foreground" /> : null}
      {labelTooltip ? <RowTooltip text={labelTooltip}>{label}</RowTooltip> : label}
      {row.content ? <Content content={row.content} /> : null}
      {row.badge ? <WorkStatusPill {...pillStyle(row.badge.tone)}>{row.badge.label}</WorkStatusPill> : null}
      {row.value ? <span dir="auto" className="shrink-0 tabular-nums" style={toneStyle(row.valueTone)}>{row.value}</span> : null}
      {row.actions?.map((action) => <Action key={action.id} action={action} />)}
    </div>
  );
  return rowTooltip ? <RowTooltip text={rowTooltip}>{body}</RowTooltip> : body;
};

const Row = React.memo<{ row: GuestStatusRow }>(({ row }) => (
  row.kind === 'note' ? <Note text={row.text} tone={row.tone} /> : <Line row={row} />
));
Row.displayName = 'GuestStatusRow';


const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_CHOICES: ReadonlyMap<string, string> = new Map();

export const GuestStatusViewBody: React.FC<{
  guestId: string;
  machineNodeId?: string | null;
  source: { path: string; interval: number };
  directory: string | null;
  sessionId: string | null;
  onStatusControls: (binding: GuestStatusControlBinding | null) => void;
  onSummary?: SummaryListener;
}> = ({ guestId, machineNodeId = null, source, directory, sessionId, onStatusControls, onSummary }) => {
  const { t, locale } = useI18n();
  const showTrackerItem = useShowTrackerItem();
  const serviceDirectory = machineNodeId
    ? directory && nodeIdOfLocation(directory) === machineNodeId ? machinePathOf(directory) : null
    : directory;
  const sendRequest = React.useMemo<GuestStatusServiceCall>(() => (
    machineNodeId
      ? (id, request) => machineGuestService(machineNodeId, id, request)
      : proxyGuestServiceRequest
  ), [machineNodeId]);
  const { view, failure, refresh } = useGuestStatusView(guestId, source.path, source.interval, serviceDirectory, sessionId, locale, sendRequest, onSummary);
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(EMPTY_SET);
  const [chosen, setChosen] = React.useState<ReadonlyMap<string, string>>(EMPTY_CHOICES);

  const act = React.useCallback((event: GuestStatusActionEvent) => {
    setBusy((current) => new Set(current).add(event.id));
    if (event.value !== undefined) {
      const value = event.value;
      setChosen((current) => new Map(current).set(event.id, value));
    }
    const forget = () => setChosen((current) => {
      if (!current.has(event.id)) return current;
      const next = new Map(current);
      next.delete(event.id);
      return next;
    });
    void postGuestStatusAction(guestId, source.path, { directory: serviceDirectory, sessionId, locale }, event, sendRequest).then(async (result) => {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(event.id);
        return next;
      });
      if (!result.ok) {
        forget();
        toast.error(result.message ?? t('chat.workStatus.guestView.actionFailed'));
        void refresh();
        return;
      }
      await refresh();
      forget();
    });
  }, [guestId, locale, refresh, sendRequest, serviceDirectory, sessionId, source.path, t]);

  const openUrl = React.useCallback((url: string) => {
    if (machineNodeId) {
      void openMachineUrl(url, directory);
      return;
    }
    void openGuestLink(url, directory, true, showTrackerItem);
  }, [directory, machineNodeId, showTrackerItem]);

  const viewControls = view?.controls;
  const controls = React.useMemo(() => viewControls?.map((control) => {
    const disabled = control.disabled || busy.has(control.id);
    return control.kind === 'select'
      ? { ...control, value: chosen.get(control.id) ?? control.value, disabled }
      : { ...control, disabled };
  }), [busy, chosen, viewControls]);
  React.useEffect(() => {
    onStatusControls(controls && controls.length > 0 ? { controls, dispatch: act } : null);
  }, [act, controls, onStatusControls]);
  React.useEffect(() => () => onStatusControls(null), [onStatusControls]);

  const actions = React.useMemo<ActionState>(() => ({ busy, chosen, act, openUrl }), [act, busy, chosen, openUrl]);

  if (!view) {
    return failure
      ? <Note text={t(failure === 'invalid' ? 'chat.workStatus.guestView.invalid' : 'chat.workStatus.guestView.unreachable')} tone="error" />
      : <p className="flex items-center px-1 py-1 text-xs text-muted-foreground">{t('chat.workStatus.guestView.reading')}<BusyDots /></p>;
  }
  return (
    <ActionContext.Provider value={actions}>
      {failure ? <Note text={t(failure === 'invalid' ? 'chat.workStatus.guestView.invalid' : 'chat.workStatus.guestView.unreachable')} tone="error" /> : null}
      <div className={cn('flex flex-col', failure && 'opacity-60')}>
        {view.rows.length === 0
          ? <Note text={t('chat.workStatus.guestView.empty')} />
          : view.rows.map((row) => <Row key={row.id} row={row} />)}
      </div>
    </ActionContext.Provider>
  );
};
