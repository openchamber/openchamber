import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { toast } from '@/components/ui';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { removeMachine, retryMachine, updateMachine, type Machine } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { locationOf, machinePathOf } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { normalizePath } from '@/lib/pathNormalization';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { matchSidebarHubProject } from '@/components/session/sidebar/list/machineProjects';
import { revealMachineCheckout } from '@/hooks/useMachineCheckoutNavigation';
import { getProjectLabel } from '@/components/session/sidebar/projects/sessionProjectListActions';
import { openMachineWorkDialog } from '@/components/machine-work/machineWorkDialogState';
import { machineErrorText, machineRequestErrorText } from './machine-error';
import { browserCanOpen, machineDetails, machineNotice, visibleProjects } from './machine-row-text';
import { satelliteSummaryOf, satelliteTone } from './satellite-readiness';
import { SatelliteProjects } from './SatelliteProjects';
import { AccountWindowNotice } from './AccountWindowNotice';
import { MachineAccountFacts, type MachineAccount } from './MachineAccountFacts';
import type { AccountWindowAction } from './useAccountWindows';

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
  controls?: MachineWindowControls[];
  onChange: (id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => void;
  onSetUpAccount?: (() => void) | undefined;
  onPairAgain?: () => void;
  accountWindow?: AccountWindowAction | null;
  account?: MachineAccount | null;
}

export function MachineRow({ machine, controls = [], onChange, onSetUpAccount, onPairAgain, accountWindow, account }: MachineRowProps) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const [dialog, setDialog] = React.useState<'rename' | 'remove' | 'slots' | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [name, setName] = React.useState('');
  const [slotCount, setSlotCount] = React.useState(1);
  const hub = machine?.linked ? machine : null;
  const node = useNodesStore((state) => hub ? state.nodes.get(hub.id) : undefined);
  const registeredProjects = useProjectsStore((state) => state.projects);
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const localProjects = React.useMemo(() => registeredProjects.flatMap((project) => {
    const normalizedPath = normalizePath(project.path);
    return normalizedPath && locationOf(normalizedPath).kind === 'local' ? [{ id: project.id, label: project.label, normalizedPath }] : [];
  }), [registeredProjects]);
  const checkoutByDirectory = React.useMemo(() => {
    const localByPath = new Map(localProjects.map((project) => [project.normalizedPath, project]));
    const roots = new Set(localByPath.keys());
    return new Map((node?.projects ?? []).flatMap((checkout) => {
      const root = matchSidebarHubProject(checkout, roots);
      const project = root && localByPath.get(root);
      const directory = normalizePath(checkout.directory);
      return project && directory ? [[directory, project] as const] : [];
    }));
  }, [localProjects, node?.projects]);
  const fromAccount = machine?.source === 'account';
  const primary = controls[0];
  const displayName = machine?.name ?? primary?.label ?? '';
  const direct = machine?.routes.find((route) => route.kind === 'direct');
  const openUrl = primary ? undefined : direct?.url ?? undefined;
  const canOpenHere = openUrl !== undefined && browserCanOpen(openUrl, globalThis.location?.hostname ?? '');
  const online = hub?.reach === 'online';
  const hubDetails = hub ? machineDetails(hub, t) : null;
  const details = hubDetails?.text ?? controls.map((entry) => entry.address).join(' · ');
  const notice = machineNotice(machine);
  const noticeKey = notice === 'revoked'
    ? (fromAccount ? 'machineWork.accountMachines.refused' : 'settings.machines.revoked')
    : 'settings.machines.offline';
  const projects = hub ? visibleProjects(hub) : [];
  const keptIdentities = new Set(hub?.satellite.map((project) => project.identity));
  const keptDirectories = new Set([
    ...(hub?.satellite.map((project) => normalizePath(project.directory)) ?? []),
    ...(hub?.projects?.filter((project) => project.identity && keptIdentities.has(project.identity)).map((project) => normalizePath(project.directory)) ?? []),
    ...(node?.projects.filter((project) => project.identity && keptIdentities.has(project.identity)).map((project) => normalizePath(project.path)) ?? []),
  ]);
  const linkedProjectPaths = new Set([...checkoutByDirectory.keys()].map((directory) => normalizePath(machinePathOf(directory))));
  const needsUpdate = machine !== null && !hub && machine.reach === 'needs_update';
  const reach = hub || !primary?.status ? machine?.reach ?? 'checking' : primary.status.reach;
  const reachText = hub || !primary?.status ? t(`settings.machines.reach.${reach}`) : primary.status.text;
  const sshNotConnected = machine?.errorCode === 'ssh_not_connected';
  const error = online || sshNotConnected || notice !== null || (machine && !hub && primary) ? null
    : machineErrorText(t, machine?.errorCode, machine?.error ?? null);
  const satelliteSummary = hub ? satelliteSummaryOf(hub.satellite, Date.now()) : null;
  const expandable = hub !== null && (hub.projects !== null || hub.satellite.length > 0 || online);
  const firstCheckout = [...checkoutByDirectory].find(([, project]) => project.id === activeProjectId) ?? checkoutByDirectory.entries().next().value;
  const canOfferAddProject = hub !== null && (node !== undefined || hub.projects?.length === 0);
  const openLabel = t('sessions.sidebar.machines.remoteOpen', { machine: displayName });
  const addLabel = t('settings.machines.addProject', { machine: displayName });
  const addProject = (project: typeof localProjects[number]) => {
    if (!hub) return;
    openMachineWorkDialog({ kind: 'use-project', directory: project.normalizedPath, label: getProjectLabel(project, null), machineId: hub.id });
  };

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

  const retry = () => {
    if (machine) void run(async () => {
      const { node } = await retryMachine(machine.id);
      return () => node;
    });
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (dialog === 'remove') {
      void run(async () => {
        if (machine) {
          const { revoked } = await removeMachine(machine.id);
          if (!revoked) toast.warning(t('settings.machines.removedWithoutRevocation', { name: displayName }));
        }
        for (const entry of controls) await entry.remove();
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

  const summary = (
    <span className="min-w-0 flex-1 space-y-0.5">
      <span className="flex items-center gap-2">
        <span dir="auto" className="truncate typography-ui-label" title={displayName}>{displayName}</span>
        <span className={cn('shrink-0 rounded px-1.5 typography-micro', reachTone[reach])}>{reachText}</span>
        {controls.some((entry) => entry.isDefault) && <span className="shrink-0 typography-micro text-muted-foreground">{t('desktopHostSwitcher.header.default')}</span>}
        {satelliteSummary && (
          <span className={cn('shrink-0 rounded px-1.5 typography-micro', satelliteTone[satelliteSummary])}>
            {satelliteSummary === 'ready'
              ? t(hub?.satellite.length === 1 ? 'settings.machines.satellite.readyOne' : 'settings.machines.satellite.readyMany', { count: hub?.satellite.length ?? 0 })
              : satelliteSummary === 'removing' || satelliteSummary === 'sending_files' || satelliteSummary === 'files_refused'
                ? t(`settings.machines.satellite.state.${satelliteSummary}`)
                : t(`settings.machines.satellite.summary.${satelliteSummary}`)}
          </span>
        )}
      </span>
      {(details || error?.text) && (
        <span className="block truncate typography-meta text-muted-foreground" title={hubDetails?.title || details}>
          {error?.text && <span className="text-[var(--status-error-text)]" dir="auto">{error.text}{details && ' · '}</span>}
          <bdi>{details}</bdi>
        </span>
      )}
      {machine?.removal === 'pending' && <span dir="auto" className="block typography-meta text-[var(--status-warning-text)]">{t('settings.machines.removalPending', { name: displayName })}</span>}
      {sshNotConnected && <span dir="auto" className="block typography-meta text-[var(--status-warning-text)]">{t('settings.machines.connectForSessions')}</span>}
      {needsUpdate && <span dir="auto" className="block typography-meta text-[var(--status-warning-text)]">{t('settings.machines.updateForSessions', { name: displayName })}</span>}
      {error?.diagnostic && <span className="block truncate typography-meta text-muted-foreground" dir="ltr" title={error.diagnostic}>{error.diagnostic}</span>}
      <AccountWindowNotice action={accountWindow} name={displayName} />
    </span>
  );

  return (
    <Collapsible>
      <div className="flex min-h-11 items-center gap-2 py-1.5">
        {expandable ? (
          <CollapsibleTrigger className="group min-w-0 flex-1 justify-start gap-2 px-0 py-0 text-start hover:bg-transparent">
            <Icon name="arrow-right-s" className="size-4 shrink-0 text-muted-foreground group-data-[panel-open]:rotate-90 rtl:group-data-[panel-open]:-rotate-90" />
            {summary}
          </CollapsibleTrigger>
        ) : (
          <>
            <Icon name="computer" className="size-4 shrink-0 text-muted-foreground" />
            {summary}
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size={isMobile ? 'icon' : 'xs'} variant="ghost" disabled={busy} aria-label={t('settings.machines.actions', { name: displayName })}>
              <Icon name="more" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {firstCheckout ? (
              <DropdownMenuItem onClick={() => revealMachineCheckout(firstCheckout[1].id, firstCheckout[0])}>{openLabel}</DropdownMenuItem>
            ) : canOfferAddProject && (
              localProjects.length <= 1 ? (
                <DropdownMenuItem disabled={localProjects.length === 0} onClick={() => { if (localProjects[0]) addProject(localProjects[0]); }}>{addLabel}</DropdownMenuItem>
              ) : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{addLabel}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {localProjects.map((project) => <DropdownMenuItem key={project.id} onClick={() => addProject(project)}>{getProjectLabel(project, null)}</DropdownMenuItem>)}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )
            )}
            {controls.map((entry) => (
              <React.Fragment key={entry.address}>
                {controls.length > 1 && <DropdownMenuLabel dir="ltr" className="truncate typography-micro text-muted-foreground">{entry.address}</DropdownMenuLabel>}
                <DropdownMenuItem onClick={entry.switchTo}>{t('settings.machines.window.switch')}</DropdownMenuItem>
                <DropdownMenuItem onClick={entry.openWindow}>{t('settings.machines.open')}</DropdownMenuItem>
                {entry.connection && (
                  <DropdownMenuItem onClick={entry.connection.toggle}>
                    {t(entry.connection.connected ? 'settings.remoteInstances.sidebar.actions.disconnect' : 'settings.remoteInstances.sidebar.actions.connect')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuCheckboxItem checked={entry.isDefault} onCheckedChange={() => entry.setDefault()}>{t('settings.machines.window.startHere')}</DropdownMenuCheckboxItem>
                <DropdownMenuItem onClick={entry.edit}>{t('settings.machines.window.edit')}</DropdownMenuItem>
              </React.Fragment>
            ))}
            {accountWindow && (
              <DropdownMenuItem disabled={accountWindow.disabled} onClick={accountWindow.open}>
                {t(primary ? 'settings.machines.window.reconnect' : 'settings.machines.window.switch')}
              </DropdownMenuItem>
            )}
            {machine && (primary || accountWindow) && <DropdownMenuSeparator />}
            {machine && <DropdownMenuItem onClick={() => { setName(displayName); setDialog('rename'); }}>{t('settings.machines.rename')}</DropdownMenuItem>}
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
            {hub && (
              <DropdownMenuItem disabled={!online || !hub.slots} onClick={() => { setSlotCount(hub.slots?.total ?? 1); setDialog('slots'); }}>{t('settings.machines.slotsEdit')}</DropdownMenuItem>
            )}
            {machine && !online && (
              <DropdownMenuItem onClick={retry}>{t('settings.machines.retry')}</DropdownMenuItem>
            )}
            {openUrl && (canOpenHere
              ? <DropdownMenuItem onClick={() => void openExternalUrl(openUrl)}>{t('settings.machines.openTab')}</DropdownMenuItem>
              : <DropdownMenuItem disabled>{t('settings.machines.openTabUnavailable', { name: displayName })}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDialog('remove')}>
              {t('settings.machines.remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {account !== undefined && <div className="ps-6"><MachineAccountFacts account={account} onSetUp={onSetUpAccount} /></div>}
      {notice && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 ps-6 pb-1.5">
          <span dir="auto" className="typography-meta text-[var(--status-error-text)]">
            {notice === 'account-access-revoked'
              ? t('settings.machines.error.account_access_revoked', { machine: displayName })
              : t(noticeKey, { name: displayName })}
          </span>
          {notice === 'revoked' && !fromAccount && onPairAgain && (
            <Button type="button" size="xs" variant="outline" onClick={onPairAgain}>{t('settings.machines.pairAgain')}</Button>
          )}
          {(notice === 'offline' || fromAccount) && (
            <Button type="button" size="xs" variant="outline" disabled={busy} onClick={retry}>
              {t(notice === 'offline' ? 'settings.machines.checkAgain' : 'settings.machines.retry')}
            </Button>
          )}
        </div>
      )}
      {expandable && hub && (
        <CollapsibleContent className="space-y-1.5 pb-2 ps-6">
          {hub.projects !== null && projects.length === 0 && checkoutByDirectory.size === 0 && hub.satellite.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.projects.empty')}</p>}
          {Array.from(checkoutByDirectory, ([directory, project]) => !keptDirectories.has(normalizePath(machinePathOf(directory))) && (
            <Button key={directory} type="button" size="xs" variant="ghost" className="max-w-full justify-start gap-1.5" onClick={() => revealMachineCheckout(project.id, directory)}>
              <Icon name="folders" className="size-3 shrink-0" />
              <span dir="auto" className="truncate">{getProjectLabel(project, null)}</span>
            </Button>
          ))}
          {projects.filter((project) => !linkedProjectPaths.has(normalizePath(project.directory))).map((project) => (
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
            {dialog === 'remove' && <DialogDescription>{t(primary ? 'settings.machines.removeDescriptionWindow' : 'settings.machines.removeDescription')}</DialogDescription>}
            {dialog === 'slots' && <DialogDescription>{t('settings.machines.slots.info')}</DialogDescription>}
          </DialogHeader>
          <form className="space-y-4" onSubmit={submit}>
            {dialog === 'slots' && (
              <NumberInput value={slotCount} min={1} max={64} disabled={busy} aria-label={t('settings.machines.slots.labelPlain')} onValueChange={(value) => setSlotCount(Math.round(value))} />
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
