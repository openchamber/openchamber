import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { reloadAccountMachine, runMachineConnect } from '@/lib/account/machineConnectFlow';
import { isConnectable } from '@/lib/account/machines';
import { attachDesktopWindow, desktopHostsGet, importDesktopHostFromAccount, importDesktopHostPairing, tryOpenDesktopHost, type DesktopHost, type WindowChoice } from '@/lib/desktopHosts';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

async function accountWindow(choice: WindowChoice, current: () => boolean) {
  const status = useOpenChamberAccountStore.getState().status;
  if (!status?.available) return;
  for (const account of status.accounts) {
    if (!current()) return;
    const list = await accountActions.machines(account.id);
    if (!list.ok || !current()) continue;
    const machine = list.value.find((entry) => entry.serverId === choice.serverId && isConnectable(entry));
    if (!machine) continue;
    let host: DesktopHost | undefined;
    await runMachineConnect(account.id, machine, {
      grant: accountActions.connectGrant,
      reload: (id, target) => reloadAccountMachine(accountActions.machines, id, target),
      requestKeys: async () => false,
      openApproval: () => undefined,
      connector: async (verified, grant) => {
        if (!current() || verified.serverId !== choice.serverId
          || !verified.routes.some((route) => route.kind === 'relay' && route.serverId === choice.serverId)) return 'unreachable';
        const imported = await importDesktopHostFromAccount(verified, grant, [], current);
        host = imported.hosts[0];
        return 'connected';
      },
    });
    if (host) return host;
  }
}

type Selection = { choice: WindowChoice; newWindow: boolean };

function failureKey(message: string): I18nKey {
  switch (message) {
    case 'invalid-connect-link': return 'settings.machines.error.invalid_link';
    case 'unsupported-headers': return 'connectLink.headers.computerUnsupported';
    case 'server-mismatch': return 'settings.machines.error.server_mismatch';
    case 'connection-failed': return 'settings.machines.error.enroll_failed';
    case 'pairing-redeem-failed': return 'settings.machines.error.pairing_refused';
    default: return 'desktopHostSwitcher.error.failedToSave';
  }
}

type ConnectionOptions = {
  local: boolean;
  selectionToken: React.RefObject<number>;
  onReady: (host: DesktopHost, newWindow: boolean) => void;
};

function useWindowConnection({ local, selectionToken, onReady }: ConnectionOptions) {
  const { t } = useI18n();
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const attempt = React.useRef(0);

  const connect = async (selected: Selection, link?: string) => {
    const { choice, newWindow } = selected;
    const token = ++attempt.current;
    const selectedToken = ++selectionToken.current;
    const runtime = captureRuntimeInstance();
    const current = () => token === attempt.current && selectedToken === selectionToken.current && runtime();
    setSelection(selected);
    setBusy(true);
    setError('');
    const authorize = async () => {
      if (!current()) return;
      const config = await desktopHostsGet();
      if (!current()) return;
      const saved = config.hosts.find((host) => host.nodeId === choice.id && host.serverId === choice.serverId);
      if (saved && !config.remoteMachinesBlocked) {
        onReady(saved, newWindow);
        return;
      }
      const target = config.unpairedWindows?.find((entry) => entry.id === choice.id && entry.serverId === choice.serverId);
      if (!target) {
        setError(t('desktopHostSwitcher.error.failedToLoad'));
        return;
      }
      const host = link
        ? (await importDesktopHostPairing(link, [], target.serverId, current)).hosts[0]
        : (local && await accountWindow(target, current)) || await tryOpenDesktopHost(target, current);
      if (!host || !current()) return;
      const attached = await attachDesktopWindow(target, host);
      if (current()) onReady(attached, newWindow);
    };
    try {
      if (navigator.locks) await navigator.locks.request(`openchamber.desktopWindow:${choice.serverId}`, authorize);
      else await authorize();
    } catch (failure) {
      if (current()) setError(t(failureKey(failure instanceof Error ? failure.message : '')));
    } finally {
      if (token === attempt.current) {
        setBusy(false);
        if (!current()) setSelection(null);
      }
    }
  };

  const cancel = () => {
    attempt.current += 1;
    setSelection(null);
    setBusy(false);
  };
  return { selection, busy, error, connect, cancel };
}

export function DesktopWindowChoices({ choices, ...options }: ConnectionOptions & { choices: WindowChoice[] }) {
  const { t } = useI18n();
  const { selection, busy, error, connect, cancel } = useWindowConnection(options);
  return choices.map((choice) => selection?.choice.id === choice.id ? (
    <form key={choice.id} className="space-y-2 p-2 typography-meta" onSubmit={(event) => {
      event.preventDefault();
      const link = event.currentTarget.querySelector('input')?.value.trim();
      if (link && !busy) void connect(selection, link);
    }}>
      <div dir="auto" className="truncate typography-ui-label">{choice.name}</div>
      <div className="grid text-muted-foreground *:col-start-1 *:row-start-1">
        <p className={cn(busy && 'invisible')}>{t('settings.machines.window.linkHelp', { name: choice.name })}</p>
        <span role="status">{busy ? t('desktopHostSwitcher.status.checking') : ''}</span>
      </div>
      <Input name="link" type="password" autoComplete="off" required dir="ltr" disabled={busy}
        placeholder={t('settings.machines.add.pairing')} aria-label={t('settings.machines.add.pairing')}
        onKeyDown={(event) => event.stopPropagation()} />
      {error && <div role="alert" className="text-[var(--error-text)]">{error}</div>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="xs" variant="ghost" onClick={cancel}>{t('desktopHostSwitcher.actions.cancel')}</Button>
        <Button type="submit" size="xs" disabled={busy} aria-busy={busy}>
          <ButtonFeedback state={busy ? 'pending' : null}>{t('desktopHostSwitcher.actions.connect')}</ButtonFeedback>
        </Button>
      </div>
    </form>
  ) : (
    <div key={choice.id} className="flex items-center gap-1 rounded-md pe-1 hover:bg-interactive-hover">
      <button type="button" className="flex flex-1 min-w-0 items-center gap-2.5 py-2 ps-2.5 text-start"
        aria-label={t('desktopHostSwitcher.actions.switchToAria', { instance: choice.name })}
        onClick={() => void connect({ choice, newWindow: false })}>
        <span className="size-[7px] rounded-full shrink-0 bg-status-warning" />
        <span className="min-w-0">
          <span dir="auto" className="block truncate typography-ui-label font-medium">{choice.name}</span>
          <span className="block typography-meta text-muted-foreground">{t('desktopHostSwitcher.status.authRequired')}</span>
        </span>
      </button>
      <button type="button" className="size-7 inline-flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
        aria-label={t('desktopHostSwitcher.actions.openInNewWindowAria')}
        onClick={() => void connect({ choice, newWindow: true })}><Icon name="window" className="size-4" /></button>
    </div>
  ));
}
