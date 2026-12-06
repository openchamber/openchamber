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

export interface MachineWindowControls {
  label: string;
  address: string;
  status: { reach: Machine['reach']; text: string } | null;
  isDefault: boolean;
  connection?: { connected: boolean; toggle: () => void };
  switchTo: () => void;
  openWindow: () => void;
  setDefault: () => void;
  edit: () => void;
  remove: () => Promise<void>;
}

interface MachineRowProps {
  machine: Machine | null;
  controls?: MachineWindowControls;
  onChange: (id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => void;
  onSetUpAccount?: (() => void) | undefined;
  fromAccount?: boolean;
}

export function MachineRow({ machine, controls, onChange, onSetUpAccount, fromAccount = false }: MachineRowProps) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const [dialog, setDialog] = React.useState<'rename' | 'remove' | 'slots' | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [name, setName] = React.useState('');
  const [slotCount, setSlotCount] = React.useState(1);
  const hub = machine?.linked ? machine : null;
  const displayName = machine?.name ?? controls?.label ?? '';
  const direct = machine?.routes.find((route) => route.kind === 'direct');
  const openUrl = controls ? undefined : direct?.url ?? undefined;
  const online = hub?.reach === 'online';
  const routeLabels = hub ? Array.from(new Set(hub.routes.map((route) => route.kind)), (kind) => {
    const address = hub.routes.filter((route) => route.kind === kind).map((route) => route.label).join(', ');
    const label = t(`settings.machines.route.${kind}`, { address });
    return kind === hub.route ? t('settings.machines.route.active', { route: label }) : label;
  }) : controls ? [controls.address] : [];
  const slots = hub && online && hub.slots ? t('settings.machines.slots.free', hub.slots) : null;
  const details = [...routeLabels, hub?.last?.version, slots].filter(Boolean).join(' · ');
  const needsUpdate = machine !== null && !hub && machine.reach === 'needs_update';
  const reach = hub || !controls?.status ? machine?.reach ?? 'checking' : controls.status.reach;
  const reachText = hub || !controls?.status ? t(`settings.machines.reach.${reach}`) : controls.status.text;
  const error = online || (machine && !hub && controls) ? null : machineErrorText(t, machine?.errorCode, machine?.error ?? null);
  const satelliteSummary = hub ? satelliteSummaryOf(hub.satellite, Date.now()) : null;
  const expandable = hub !== null && (hub.projects !== null || hub.satellite.length > 0 || online);

  const run = async (work: () => Promise<(previous: Machine | undefined) => Machine | null | undefined>) => {
    if (busy) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    try {
      const change = await work();
      if (!isCurrentRuntime()) return;
      if (machine) onChange(machine.id, change);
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
        if (machine) {
          const { revoked } = await removeMachine(machine.id);
          if (!revoked) toast.warning(t('settings.machines.removedWithoutRevocation', { name: displayName }));
        }
        await controls?.remove();
        return () => null;
      });
    }
    if (dialog === 'slots' && machine) {
      void run(async () => {
        await updateMachine(machine.id, { slots: slotCount });
        return (previous) => previous && { ...previous, slots: previous.slots && { ...previous.slots, total: slotCount, free: Math.max(0, slotCount - previous.slots.busy) } };
      });
    }
    if (dialog === 'rename' && machine && name.trim()) {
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
              <span dir="auto" className="truncate typography-ui-label" title={displayName}>{displayName}</span>
              {fromAccount && <span className="shrink-0 rounded bg-[var(--surface-elevated)] px-1.5 typography-micro text-muted-foreground">{t('machineWork.accountMachines.badge')}</span>}
              <span className={cn('shrink-0 rounded px-1.5 typography-micro', reachTone[reach])}>{reachText}</span>
              {controls?.isDefault && <span className="shrink-0 typography-micro text-muted-foreground">{t('desktopHostSwitcher.header.default')}</span>}
              {satelliteSummary && (
                <span className={cn('shrink-0 rounded px-1.5 typography-micro', satelliteTone[satelliteSummary])}>
                  {satelliteSummary === 'removing' || satelliteSummary === 'sending_files' || satelliteSummary === 'files_refused'
                    ? t(`settings.machines.satellite.state.${satelliteSummary}`)
                    : t(`settings.machines.satellite.summary.${satelliteSummary}`)}
                </span>
              )}
            </span>
            <span className="block truncate typography-meta text-muted-foreground" title={(online ? null : machine?.error) ?? details}>
              {error?.text && <span className="text-[var(--status-error-text)]" dir="auto">{error.text}{details && ' · '}</span>}
              <bdi>{details}</bdi>
            </span>
            {needsUpdate && <span dir="auto" className="block typography-meta text-[var(--status-warning-text)]">{t('settings.machines.updateForSessions', { name: displayName })}</span>}
            {error?.diagnostic && <span className="block truncate typography-meta text-muted-foreground" dir="ltr" title={error.diagnostic}>{error.diagnostic}</span>}
          </span>
        </CollapsibleTrigger>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size={isMobile ? 'icon' : 'xs'} variant="ghost" disabled={busy} aria-label={t('settings.machines.actions', { name: displayName })}>
              <Icon name="more" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {controls && (
              <>
                <DropdownMenuItem onClick={controls.switchTo}>{t('settings.machines.window.switch')}</DropdownMenuItem>
                <DropdownMenuItem onClick={controls.openWindow}>{t('settings.machines.open')}</DropdownMenuItem>
                {controls.connection && (
                  <DropdownMenuItem onClick={controls.connection.toggle}>
                    {t(controls.connection.connected ? 'settings.remoteInstances.sidebar.actions.disconnect' : 'settings.remoteInstances.sidebar.actions.connect')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuCheckboxItem checked={controls.isDefault} onCheckedChange={() => controls.setDefault()}>{t('settings.machines.window.startHere')}</DropdownMenuCheckboxItem>
                <DropdownMenuItem onClick={controls.edit}>{t('settings.machines.window.edit')}</DropdownMenuItem>
                {machine && <DropdownMenuSeparator />}
              </>
            )}
            {machine && <DropdownMenuItem onClick={() => { setName(displayName); setDialog('rename'); }}>{t('settings.machines.rename')}</DropdownMenuItem>}
            {hub && online && hub.slots && (
              <DropdownMenuItem onClick={() => { setSlotCount(hub.slots?.total ?? 1); setDialog('slots'); }}>{t('settings.machines.slotsEdit')}</DropdownMenuItem>
            )}
            {hub && (
              <DropdownMenuCheckboxItem
                checked={hub.auto}
                onCheckedChange={(auto) => void run(async () => {
                  await updateMachine(hub.id, { auto });
                  return (previous) => previous && { ...previous, auto };
                })}
              >
                <span>
                  <span className="block">{t('settings.machines.auto')}</span>
                  <span className="block max-w-48 typography-meta text-muted-foreground">{t('settings.machines.autoInfo')}</span>
                </span>
              </DropdownMenuCheckboxItem>
            )}
            {machine && !online && (
              <DropdownMenuItem onClick={() => void run(async () => {
                const { node } = await retryMachine(machine.id);
                return () => node;
              })}>{t('settings.machines.retry')}</DropdownMenuItem>
            )}
            {onSetUpAccount && online && <DropdownMenuItem onClick={onSetUpAccount}>{t('machineWork.account.menu')}</DropdownMenuItem>}
            {openUrl && <DropdownMenuItem onClick={() => void openExternalUrl(openUrl)}>{t('settings.machines.openTab')}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDialog('remove')}>
              {t('settings.machines.remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {expandable && hub && (
        <CollapsibleContent className="space-y-1.5 pb-2 ps-6">
          {hub.projects?.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.projects.empty')}</p>}
          {hub.projects?.map((project) => (
            <div key={project.directory} className="flex items-baseline gap-2">
              <span dir="auto" title={project.name} className="truncate typography-ui-label">{project.name}</span>
              {project.identity && <span dir="auto" title={project.identity} className="truncate typography-meta text-muted-foreground">{project.identity}</span>}
            </div>
          ))}
          <SatelliteProjects machine={hub} onChange={onChange} />
        </CollapsibleContent>
      )}
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !busy) setDialog(null); }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>{dialog === 'remove' ? t('settings.machines.removeTitle', { name: displayName }) : dialog === 'slots' ? t('settings.machines.slotsEditTitle', { name: displayName }) : t('settings.machines.rename')}</DialogTitle>
            {dialog === 'remove' && <DialogDescription>{t(controls ? 'settings.machines.removeDescriptionWindow' : 'settings.machines.removeDescription')}</DialogDescription>}
            {dialog === 'slots' && <DialogDescription>{t('settings.machines.slotsEditDescription', { name: displayName })}</DialogDescription>}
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
