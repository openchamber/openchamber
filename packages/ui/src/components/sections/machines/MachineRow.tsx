import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { SETTINGS_NUMBER_INPUT_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { BusyButton } from '@/components/sections/BusyButton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { machineGuestChatPermissions, setMachineGuestChatPermission } from '@/lib/guests/machine-client';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { toast } from '@/components/ui';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { removeMachine, retryMachine, updateMachine, type Machine } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { locationOf, machinePathOf } from '@/lib/locations/location';
import { noteMachineIcon, useNodesStore } from '@/lib/locations/nodes-store';
import { MachineIconPicker } from './MachineIconPicker';
import { machineGlyphs } from '@/lib/locations/machine-icons';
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
import { MachineUpdateAction, MachineUpdateStatus } from './MachineUpdateAction';
import { AccountMachineConnect, AccountMachineState, type AccountMachineLink } from './AccountMachineRow';
import { AccountWindowNotice } from './AccountWindowNotice';
import { MachineAccountMenuItems, MachineAccountNotice, type MachineAccount } from './MachineAccountFacts';
import type { AccountWindowAction } from './useAccountWindows';

const reachDot = {
  online: 'bg-[var(--status-success)]',
  checking: 'bg-[var(--status-info)]',
  unreachable: 'bg-[var(--status-error)]',
  needs_update: 'bg-[var(--status-warning)]',
  refused: 'bg-[var(--status-error)]',
} satisfies Record<Machine['reach'], string>;

export interface MachineWindowControls {
  label: string;
  address: string;
  status: { reach: Machine['reach']; text: string } | null;
  isDefault: boolean;
  isCurrent: boolean;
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
  listedOnOtherServer?: string | undefined;
  onChange: (id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => void;
  onSetUpAccount?: (() => void) | undefined;
  onPairAgain?: () => void;
  accountWindow?: AccountWindowAction | null;
  accountLink?: AccountMachineLink | undefined;
  account?: MachineAccount | null;
  accountPending?: boolean;
}

export function MachineRow({ machine, controls = [], listedOnOtherServer, onChange, onSetUpAccount, onPairAgain, accountWindow, accountLink, account, accountPending = false }: MachineRowProps) {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const addressLabelId = React.useId();
  const [dialog, setDialog] = React.useState<'rename' | 'remove' | 'remove-connection' | 'slots' | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [name, setName] = React.useState('');
  const [slotCount, setSlotCount] = React.useState(1);
  const menuRead = React.useRef(0);
  const [chatPermissions, setChatPermissions] = React.useState<Awaited<ReturnType<typeof machineGuestChatPermissions>>>({});
  const hub = machine?.linked ? machine : null;
  const hubId = listedOnOtherServer === undefined ? hub?.id : null;
  const onMenuOpen = (open: boolean) => {
    const read = ++menuRead.current;
    setChatPermissions({});
    if (!open || !hubId) return;
    const runtime = getRuntimeKey();
    void machineGuestChatPermissions(hubId).then((permissions) => {
      if (read === menuRead.current && getRuntimeKey() === runtime) setChatPermissions(permissions);
    }, () => {
      if (read === menuRead.current && getRuntimeKey() === runtime) toast.error(t('settings.machines.requestFailed'));
    });
  };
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
  const hasWindow = controls.length > 0;
  const currentWindow = controls.find((entry) => entry.isCurrent);
  const primary = listedOnOtherServer === undefined ? controls[0] : undefined;
  const displayName = machine?.name ?? primary?.label ?? '';
  const direct = machine?.routes.find((route) => route.kind === 'direct');
  const openUrl = primary ? undefined : direct?.url ?? undefined;
  const canOpenHere = openUrl !== undefined && browserCanOpen(openUrl, globalThis.location?.hostname ?? '');
  const online = hub?.reach === 'online';
  const hubDetails = hub ? machineDetails(hub, t) : null;
  const details = hubDetails?.compactText ?? controls.map((entry) => entry.address).join(' · ');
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
  const selfConnectionStatus = !hub && machine?.errorCode === 'own_server' ? currentWindow?.status : null;
  const windowStatus = selfConnectionStatus ?? (hub ? null : primary?.status);
  const reach = windowStatus?.reach ?? machine?.reach ?? 'checking';
  const reachText = windowStatus?.text ?? t(`settings.machines.reach.${reach}`);
  const sshNotConnected = machine?.errorCode === 'ssh_not_connected';
  const error = online || sshNotConnected || notice !== null || selfConnectionStatus || (machine && !hub && primary) ? null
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
        if (listedOnOtherServer === undefined) for (const entry of controls) await entry.remove();
        return () => null;
      });
    }
    if (dialog === 'remove-connection') {
      void run(async () => {
        for (const entry of controls) await entry.remove();
        return (previous) => previous;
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

  const visibleLinkedCheckouts = Array.from(checkoutByDirectory).filter(([directory]) => !keptDirectories.has(normalizePath(machinePathOf(directory))));
  const visibleUnlinkedProjects = projects.filter((project) => !linkedProjectPaths.has(normalizePath(project.directory)));
  const hasVisibleProjects = visibleLinkedCheckouts.length > 0 || visibleUnlinkedProjects.length > 0;
  const slots = online ? hub?.slots : undefined;
  const removing = dialog === 'remove' || dialog === 'remove-connection';
  const dialogTitle = {
    rename: t('settings.machines.rename'),
    slots: t('settings.machines.slotsEditTitle', { name: displayName }),
    remove: listedOnOtherServer === undefined ? t('settings.machines.removeTitle', { name: displayName }) : t('settings.machines.removeFromTitle', { name: displayName, computer: listedOnOtherServer }),
    'remove-connection': t('settings.machines.window.removeTitle', { name: displayName }),
  };

  return (
    <div className="oc-tile flex min-w-0 flex-col gap-3 rounded-[var(--oc-radius-tile)] p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-h-7 min-w-0 items-center gap-1.5">
            {hub && online ? (
              <MachineIconPicker value={node?.icon ?? hub.icon ?? 'server'} disabled={busy} onSelect={icon => void run(async () => {
                const current = captureRuntimeInstance();
                await updateMachine(hub.id, { icon });
                if (current()) noteMachineIcon(hub.id, hub.serverId, icon);
                return previous => {
                  if (previous?.serverId !== hub.serverId) return previous;
                  return { ...previous, icon };
                };
              })} />
            ) : <Icon name={machineGlyphs[node?.icon ?? machine?.icon ?? 'server']} className="size-4 shrink-0 text-muted-foreground" />}
            <span dir="auto" className="truncate typography-ui-label font-medium" title={displayName}>{displayName}</span>
            <span className={cn('size-1.5 shrink-0 rounded-full', reachDot[reach])} title={reachText} role="img" aria-label={reachText} />
            {currentWindow && <span className="shrink-0 typography-micro text-muted-foreground">{t('desktopHostSwitcher.header.current')}</span>}
            {controls.some((entry) => entry.isDefault) && <span className="shrink-0 typography-micro text-muted-foreground">{t('desktopHostSwitcher.header.default')}</span>}
            {satelliteSummary && (
              <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 typography-micro font-medium', satelliteTone[satelliteSummary])}>
                {satelliteSummary === 'ready'
                  ? t(hub?.satellite.length === 1 ? 'settings.machines.satellite.readyOne' : 'settings.machines.satellite.readyMany', { count: hub?.satellite.length ?? 0 })
                  : satelliteSummary === 'removing' || satelliteSummary === 'sending_files' || satelliteSummary === 'files_refused'
                    ? t(`settings.machines.satellite.state.${satelliteSummary}`)
                    : t(`settings.machines.satellite.summary.${satelliteSummary}`)}
              </span>
            )}
          </div>
          {(details || error?.text) && (
            <div className="truncate typography-meta text-muted-foreground" title={hubDetails?.title || details}>
              {error?.text && <span className="text-[var(--status-error-text)]" dir="auto">{error.text}{details && ' · '}</span>}
              <bdi>{details}</bdi>
            </div>
          )}
          {machine?.removal === 'pending' && <div dir="auto" className="typography-meta text-[var(--status-warning-text)]">{t('settings.machines.removalPending', { name: displayName })}</div>}
          {sshNotConnected && <div dir="auto" className="typography-meta text-[var(--status-warning-text)]">{t('settings.machines.connectForSessions')}</div>}
          {needsUpdate && <div dir="auto" className="typography-meta text-[var(--status-warning-text)]">{t('settings.machines.updateForSessions', { name: displayName })}</div>}
          {hub && <MachineUpdateStatus machine={hub} />}
          {error?.diagnostic && <div className="truncate typography-micro text-muted-foreground" dir="ltr" title={error.diagnostic}>{error.diagnostic}</div>}
          {accountLink && <AccountMachineState {...accountLink} />}
          <AccountWindowNotice action={accountWindow} name={displayName} />
        </div>
        {accountLink && <AccountMachineConnect {...accountLink} />}
        {hub && <MachineUpdateAction machine={hub} variant="row" className="mt-0.5" onMachineChange={(next) => onChange(hub.id, () => next)} />}
        <DropdownMenu onOpenChange={onMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button type="button" size={isMobile ? 'icon' : 'xs'} variant="ghost" className="-me-1.5 shrink-0" disabled={busy} aria-label={t('settings.machines.actions', { name: displayName })}>
              <Icon name="more" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {firstCheckout ? (
              <DropdownMenuItem onClick={() => revealMachineCheckout(firstCheckout[1], firstCheckout[0])}>{openLabel}</DropdownMenuItem>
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
            {controls.map((entry, index) => (
              <React.Fragment key={entry.address}>
                {controls.length > 1 && (
                  <DropdownMenuLabel id={`${addressLabelId}-${index}`} dir="ltr" className="flex min-w-0 items-center gap-2 typography-micro text-muted-foreground">
                    <span className="min-w-0 truncate" title={entry.address}>{entry.address}</span>
                    {entry.isCurrent && <span dir="auto" className="shrink-0 text-foreground">{' '}{t('desktopHostSwitcher.header.current')}</span>}
                  </DropdownMenuLabel>
                )}
                <DropdownMenuItem onClick={entry.switchTo} aria-describedby={controls.length > 1 ? `${addressLabelId}-${index}` : undefined}>{t('settings.machines.window.switch')}</DropdownMenuItem>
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
                {t(hasWindow ? 'settings.machines.window.reconnect' : 'settings.machines.window.switch')}
              </DropdownMenuItem>
            )}
            {machine && (hasWindow || accountWindow) && <DropdownMenuSeparator />}
            {machine && <DropdownMenuItem onClick={() => { setName(displayName); setDialog('rename'); }}>{t('settings.machines.rename')}</DropdownMenuItem>}
            {hub && (
              <DropdownMenuCheckboxItem
                checked={hub.agents}
                onCheckedChange={(agents) => void run(async () => {
                  await updateMachine(hub.id, { agents });
                  return (previous) => previous && { ...previous, agents };
                })}
              >
                <span>
                  <span className="block">{t('settings.machines.agents')}</span>
                  <span className="block max-w-48 typography-meta text-muted-foreground">{t('settings.machines.agentsInfo')}</span>
                </span>
              </DropdownMenuCheckboxItem>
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
            {hub && (
              <DropdownMenuItem disabled={!online || !hub.slots} onClick={() => { setSlotCount(hub.slots?.total ?? 1); setDialog('slots'); }}>{t('settings.machines.slotsEdit')}</DropdownMenuItem>
            )}
            {hubId && Object.keys(chatPermissions).length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('chat.modelControls.permissions')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {Object.entries(chatPermissions).map(([id, { allowed }]) => (
                    <DropdownMenuItem key={id} onClick={() => {
                      void setMachineGuestChatPermission(hubId, id, null).then((saved) => {
                        if (!saved) toast.error(t('settings.machines.requestFailed'));
                      }, () => toast.error(t('settings.machines.requestFailed')));
                    }}>
                      {id} · {t(allowed ? 'settings.common.permission.allow' : 'settings.common.permission.deny')} · {t('settings.common.actions.reset')}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {machine && !online && (
              <DropdownMenuItem onClick={retry}>{t('settings.machines.retry')}</DropdownMenuItem>
            )}
            {openUrl && (canOpenHere
              ? <DropdownMenuItem onClick={() => void openExternalUrl(openUrl)}>{t('settings.machines.openTab')}</DropdownMenuItem>
              : !hasWindow && <DropdownMenuItem disabled>{t('settings.machines.openTabUnavailable', { name: displayName })}</DropdownMenuItem>)}
            {account && <DropdownMenuSeparator />}
            <MachineAccountMenuItems account={account} />
            <DropdownMenuSeparator />
            {listedOnOtherServer !== undefined && (
              <DropdownMenuItem variant="destructive" onClick={() => setDialog('remove-connection')}>
                {t('settings.machines.window.remove')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onClick={() => setDialog('remove')}>
              {listedOnOtherServer === undefined ? t('settings.machines.remove') : t('settings.machines.removeFrom', { computer: listedOnOtherServer })}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {notice && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span dir="auto" className="typography-meta text-[var(--status-error-text)]">
            {notice === 'account-access-revoked'
              ? t('settings.machines.error.account_access_revoked', { machine: displayName })
              : t(noticeKey, { name: displayName })}
          </span>
          {notice === 'revoked' && !fromAccount && onPairAgain && (
            <Button type="button" size="sm" variant="outline" onClick={onPairAgain}>{t('settings.machines.pairAgain')}</Button>
          )}
          {(notice === 'offline' || fromAccount) && (
            <BusyButton type="button" size="sm" variant="outline" busy={busy} onClick={retry}>
              {t(notice === 'offline' ? 'settings.machines.checkAgain' : 'settings.machines.retry')}
            </BusyButton>
          )}
        </div>
      )}
      {slots && <SlotMeter slots={slots} />}
      {expandable && hub && hasVisibleProjects && (
        <div className="flex flex-wrap items-center gap-1.5">
          {visibleLinkedCheckouts.map(([directory, project]) => (
            <button
              key={directory}
              type="button"
              className="oc-tile-inset inline-flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-md px-2 typography-meta text-foreground oc-control-focus outline-none"
              onClick={() => revealMachineCheckout(project, directory)}
            >
              <Icon name="folder" className="size-3.5 shrink-0 text-muted-foreground" />
              <span dir="auto" className="truncate">{getProjectLabel(project, null)}</span>
            </button>
          ))}
          {visibleUnlinkedProjects.map((project) => (
            <span
              key={project.directory}
              title={project.identity ?? project.name}
              className="oc-tile-inset inline-flex h-6 max-w-full items-center gap-1.5 rounded-md px-2 typography-meta text-muted-foreground"
            >
              <Icon name="folder" className="size-3.5 shrink-0" />
              <span dir="auto" className="truncate">{project.name}</span>
            </span>
          ))}
        </div>
      )}
      {expandable && hub && <SatelliteProjects machine={hub} onChange={onChange} />}
      <MachineAccountNotice account={account} pending={accountPending} onSetUp={onSetUpAccount} />
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !busy) setDialog(null); }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>{dialogTitle[dialog ?? 'rename']}</DialogTitle>
            {dialog === 'remove' && <DialogDescription>{t(primary ? 'settings.machines.removeDescriptionWindow' : 'settings.machines.removeDescription')}</DialogDescription>}
            {dialog === 'remove-connection' && <DialogDescription>{t('settings.machines.window.removeDescription', { name: displayName, computer: listedOnOtherServer ?? '' })}</DialogDescription>}
            {dialog === 'slots' && <DialogDescription>{t('settings.machines.slotsEditInfo', { name: displayName })}</DialogDescription>}
          </DialogHeader>
          <form className="space-y-4" onSubmit={submit}>
            {dialog === 'slots' && (
              <NumberInput value={slotCount} min={1} max={64} disabled={busy} aria-label={t('settings.machines.slots.labelPlain')} className={SETTINGS_NUMBER_INPUT_CLASS} onValueChange={(value) => setSlotCount(Math.round(value))} />
            )}
            {dialog === 'rename' && (
              <Input value={name} onChange={(event) => setName(event.target.value)} aria-label={t('settings.machines.name')} maxLength={80} required disabled={busy} />
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDialog(null)} disabled={busy}>{t('settings.machines.cancel')}</Button>
              <BusyButton type="submit" variant={removing ? 'destructive-confirm' : 'default'} busy={busy} pending={busy} disabled={dialog === 'rename' && !name.trim()}>
                {t(removing ? 'settings.machines.remove' : 'settings.machines.save')}
              </BusyButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SlotMeter({ slots }: { slots: NonNullable<Machine['slots']> }) {
  const { t } = useI18n();
  if (slots.busy === 0) {
    return <div className="typography-meta text-muted-foreground">{t('settings.machines.slots.idle', { total: slots.total })}</div>;
  }
  const busyShare = Math.min(1, slots.busy / slots.total);
  return (
    <div className="flex items-center gap-2 typography-meta text-muted-foreground">
      <span className="oc-tile-inset relative h-1.5 w-16 shrink-0 overflow-hidden rounded-full" aria-hidden="true">
        <span className="absolute inset-y-0 start-0 w-full origin-left rounded-full bg-[var(--status-info)] rtl:origin-right" style={{ transform: `scaleX(${busyShare})` }} />
      </span>
      <span className="tabular-nums">{t('settings.machines.slots.running', { busy: slots.busy, total: slots.total })}</span>
    </div>
  );
}
