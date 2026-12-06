import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { toast } from '@/components/ui';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { removeMachine, retryMachine, updateMachine, type Machine } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { machineErrorText, machineRequestErrorText } from './machine-error';
import { satelliteSummaryOf, satelliteTone } from './satellite-readiness';
import { SatelliteProjects } from './SatelliteProjects';

const reachTone = {
  online: 'bg-[var(--status-success-background)] text-[var(--status-success-text)]',
  checking: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
  unreachable: 'bg-[var(--status-error-background)] text-[var(--status-error-text)]',
  needs_update: 'bg-[var(--status-warning-background)] text-[var(--status-warning-text)]',
  refused: 'bg-[var(--status-error-background)] text-[var(--status-error-text)]',
} satisfies Record<Machine['reach'], string>;

interface MachineRowProps {
  machine: Machine;
  onChange: (id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => void;
  onSetUpAccount?: () => void;
  fromAccount?: boolean;
}

export function MachineRow({ machine, onChange, onSetUpAccount, fromAccount = false }: MachineRowProps) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const [dialog, setDialog] = React.useState<'rename' | 'remove' | 'slots' | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [name, setName] = React.useState('');
  const [slotCount, setSlotCount] = React.useState(1);
  const direct = machine.routes.find((route) => route.kind === 'direct');
  const openUrl = direct?.url ?? undefined;
  const online = machine.reach === 'online';
  const routes = new Set(machine.routes.map((route) => route.kind));
  const routeLabels = Array.from(routes, (kind) => {
    const address = machine.routes.filter((route) => route.kind === kind).map((route) => route.label).join(', ');
    const label = t(`settings.machines.route.${kind}`, { address });
    return kind === machine.route ? t('settings.machines.route.active', { route: label }) : label;
  });
  const slots = online && machine.slots ? t('settings.machines.slots.free', machine.slots) : null;
  const details = [...routeLabels, machine.last?.version, slots].filter(Boolean).join(' · ');
  const error = online ? null : machineErrorText(t, machine.errorCode, machine.error);
  const satelliteSummary = satelliteSummaryOf(machine.satellite, Date.now());
  const expandable = machine.projects !== null || machine.satellite.length > 0 || online;

  const run = async (work: () => Promise<(previous: Machine | undefined) => Machine | null | undefined>) => {
    if (busy) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    try {
      const change = await work();
      if (!isCurrentRuntime()) return;
      onChange(machine.id, change);
      setDialog(null);
    } catch (failure) {
      if (isCurrentRuntime()) {
        const { text, diagnostic } = machineRequestErrorText(t, failure, 'settings.machines.requestFailed');
        toast.error(text, { description: diagnostic });
      }
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (dialog === 'remove') {
      void run(async () => {
        const { revoked } = await removeMachine(machine.id);
        if (!revoked) toast.warning(t('settings.machines.removedWithoutRevocation', { name: machine.name }));
        return () => null;
      });
    }
    if (dialog === 'slots') {
      void run(async () => {
        await updateMachine(machine.id, { slots: slotCount });
        return (previous) => previous && { ...previous, slots: previous.slots && { ...previous.slots, total: slotCount, free: Math.max(0, slotCount - previous.slots.busy) } };
      });
    }
    if (dialog === 'rename' && name.trim()) {
      void run(async () => {
        const next = name.trim();
        await updateMachine(machine.id, { name: next });
        return (previous) => previous && { ...previous, name: next };
      });
    }
  };

  return (
    <Collapsible>
      <div className="flex items-center gap-2 py-1.5">
        <CollapsibleTrigger
          disabled={!expandable}
          className="group min-h-11 min-w-0 flex-1 justify-start gap-2 px-0 hover:bg-transparent"
        >
          <Icon name="arrow-right-s" className="size-4 shrink-0 text-muted-foreground group-data-[panel-open]:rotate-90 rtl:group-data-[panel-open]:-rotate-90 group-disabled:invisible" />
          <span className="min-w-0 space-y-0.5">
            <span className="flex items-center gap-2">
              <span dir="auto" className="truncate typography-ui-label" title={machine.name}>{machine.name}</span>
              {fromAccount && <span className="shrink-0 rounded bg-[var(--surface-elevated)] px-1.5 typography-micro text-muted-foreground">{t('machineWork.accountMachines.badge')}</span>}
              <span className={cn('shrink-0 rounded px-1.5 typography-micro', reachTone[machine.reach])}>
                {t(`settings.machines.reach.${machine.reach}`)}
              </span>
              {satelliteSummary && (
                <span className={cn('shrink-0 rounded px-1.5 typography-micro', satelliteTone[satelliteSummary])}>
                  {satelliteSummary === 'removing' || satelliteSummary === 'sending_files' || satelliteSummary === 'files_refused'
                    ? t(`settings.machines.satellite.state.${satelliteSummary}`)
                    : t(`settings.machines.satellite.summary.${satelliteSummary}`)}
                </span>
              )}
            </span>
            <span className="block truncate typography-meta text-muted-foreground" title={(online ? null : machine.error) ?? details}>
              {error?.text && <span className="text-[var(--status-error-text)]" dir="auto">{error.text}{details && ' · '}</span>}
              <bdi>{details}</bdi>
            </span>
            {error?.diagnostic && <span className="block truncate typography-meta text-muted-foreground" dir="ltr" title={error.diagnostic}>{error.diagnostic}</span>}
          </span>
        </CollapsibleTrigger>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size={isMobile ? 'icon' : 'xs'} variant="ghost" disabled={busy} aria-label={t('settings.machines.actions', { name: machine.name })}>
              <Icon name="more" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => { setName(machine.name); setDialog('rename'); }}>{t('settings.machines.rename')}</DropdownMenuItem>
            {online && machine.slots && (
              <DropdownMenuItem onClick={() => { setSlotCount(machine.slots?.total ?? 1); setDialog('slots'); }}>{t('settings.machines.slotsEdit')}</DropdownMenuItem>
            )}
            <DropdownMenuCheckboxItem
              checked={machine.auto}
              onCheckedChange={(auto) => void run(async () => {
                await updateMachine(machine.id, { auto });
                return (previous) => previous && { ...previous, auto };
              })}
            >
              <span>
                <span className="block">{t('settings.machines.auto')}</span>
                <span className="block max-w-48 typography-meta text-muted-foreground">{t('settings.machines.autoInfo')}</span>
              </span>
            </DropdownMenuCheckboxItem>
            {!online && (
              <DropdownMenuItem onClick={() => void run(async () => {
                const { node } = await retryMachine(machine.id);
                return () => node;
              })}>{t('settings.machines.retry')}</DropdownMenuItem>
            )}
            {onSetUpAccount && online && <DropdownMenuItem onClick={onSetUpAccount}>{t('machineWork.account.menu')}</DropdownMenuItem>}
            {openUrl && <DropdownMenuItem onClick={() => void openExternalUrl(openUrl)}>{t('settings.machines.open')}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDialog('remove')}>
              {t('settings.machines.remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {expandable && (
        <CollapsibleContent className="space-y-1.5 pb-2 ps-6">
          {machine.projects?.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.projects.empty')}</p>}
          {machine.projects?.map((project) => (
            <div key={project.directory} className="flex items-baseline gap-2">
              <span dir="auto" title={project.name} className="truncate typography-ui-label">{project.name}</span>
              {project.identity && <span dir="auto" title={project.identity} className="truncate typography-meta text-muted-foreground">{project.identity}</span>}
            </div>
          ))}
          <SatelliteProjects machine={machine} onChange={onChange} />
        </CollapsibleContent>
      )}
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !busy) setDialog(null); }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>{dialog === 'remove' ? t('settings.machines.removeTitle', { name: machine.name }) : dialog === 'slots' ? t('settings.machines.slotsEditTitle', { name: machine.name }) : t('settings.machines.rename')}</DialogTitle>
            {dialog === 'remove' && <DialogDescription>{t('settings.machines.removeDescription')}</DialogDescription>}
            {dialog === 'slots' && <DialogDescription>{t('settings.machines.slotsEditDescription', { name: machine.name })}</DialogDescription>}
          </DialogHeader>
          <form className="space-y-4" onSubmit={submit}>
            {dialog === 'slots' && (
              <NumberInput value={slotCount} min={1} max={64} disabled={busy} aria-label={t('settings.machines.slots.label')} onValueChange={(value) => setSlotCount(Math.round(value))} />
            )}
            {dialog === 'rename' && (
              <Input value={name} onChange={(event) => setName(event.target.value)} aria-label={t('settings.machines.name')} maxLength={80} required disabled={busy} />
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)} disabled={busy}>{t('settings.machines.cancel')}</Button>
              <Button type="submit" variant={dialog === 'remove' ? 'destructive' : 'default'} disabled={busy || (dialog === 'rename' && !name.trim())}>
                {dialog === 'remove' ? t('settings.machines.remove') : t('settings.machines.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Collapsible>
  );
}
