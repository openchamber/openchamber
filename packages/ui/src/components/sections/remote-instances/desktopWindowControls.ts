import type { MachineWindowControls } from '@/components/sections/machines/MachineRow';
import type { I18nKey } from '@/lib/i18n';
import type { DesktopHost, HostProbeResult } from '@/lib/desktopHosts';
import { redactSensitiveUrl } from '@/lib/desktopHosts';
import type { DesktopSshInstance, DesktopSshInstanceStatus } from '@/lib/desktopSsh';
import type { Machine } from '@/lib/locations/nodes-api';

const probeStatus = {
  ok: { reach: 'online', key: 'desktopHostSwitcher.status.connected' },
  auth: { reach: 'refused', key: 'desktopHostSwitcher.status.authRequired' },
  'update-recommended': { reach: 'online', key: 'desktopHostSwitcher.status.updateRecommended' },
  incompatible: { reach: 'needs_update', key: 'desktopHostSwitcher.status.incompatible' },
  'wrong-service': { reach: 'refused', key: 'desktopHostSwitcher.status.wrongService' },
  'relay-limit': { reach: 'unreachable', key: 'desktopHostSwitcher.status.relayLimit' },
  unreachable: { reach: 'unreachable', key: 'desktopHostSwitcher.status.unreachable' },
} satisfies Record<HostProbeResult['status'], { reach: Machine['reach']; key: I18nKey }>;

const sshReach = (phase: string | undefined): Machine['reach'] => {
  if (phase === 'ready') return 'online';
  if (phase === 'error') return 'unreachable';
  return phase && phase !== 'idle' ? 'checking' : 'unreachable';
};

interface WindowState {
  t: (key: I18nKey, params?: Record<string, string | number>) => string;
  defaultHostId: string | null;
  currentHostId: string;
  probes: Record<string, HostProbeResult>;
  sshInstances: readonly DesktopSshInstance[];
  sshStatuses: Record<string, DesktopSshInstanceStatus | undefined>;
  sshStateText: (phase: string | undefined) => string;
}

interface WindowActions {
  run: (work: Promise<void>) => void;
  connectSsh: (id: string) => Promise<void>;
  switchTo: (host: DesktopHost, ssh: DesktopSshInstance | null) => Promise<void>;
  openWindow: (host: DesktopHost) => Promise<void>;
  setDefault: (hostId: string) => void;
  edit: (host: DesktopHost, ssh: DesktopSshInstance | null) => void;
  toggleSsh: (id: string, connected: boolean) => void;
  remove: (host: DesktopHost, ssh: DesktopSshInstance | null) => Promise<void>;
}

export const desktopWindowControls = (state: WindowState, actions: WindowActions) => (host: DesktopHost): MachineWindowControls => {
  const ssh = state.sshInstances.find((instance) => instance.id === host.id) ?? null;
  const isDefault = state.defaultHostId === host.id;
  const isCurrent = state.currentHostId === host.id;
  if (ssh) {
    const phase = state.sshStatuses[ssh.id]?.phase;
    const connected = phase === 'ready';
    const whenReady = (then: () => Promise<void>) => actions.run((connected ? Promise.resolve() : actions.connectSsh(ssh.id)).then(then));
    return {
      label: host.label,
      address: ssh.sshParsed?.destination || ssh.sshCommand,
      status: { reach: sshReach(phase), text: state.sshStateText(phase) },
      isDefault,
      isCurrent,
      connection: { connected, toggle: () => actions.toggleSsh(ssh.id, connected) },
      switchTo: () => whenReady(() => actions.switchTo(host, ssh)),
      openWindow: () => whenReady(() => actions.openWindow(host)),
      setDefault: () => actions.setDefault(isDefault ? 'local' : host.id),
      edit: () => actions.edit(host, ssh),
      remove: () => actions.remove(host, ssh),
    };
  }
  const probe = state.probes[host.id];
  const relayOnly = Boolean(host.relay) && host.url.startsWith('relay://');
  return {
    label: redactSensitiveUrl(host.label),
    address: relayOnly ? state.t('mobile.connect.relay.badge') : redactSensitiveUrl(host.apiUrl || host.url),
    status: probe ? { reach: probeStatus[probe.status].reach, text: state.t(probeStatus[probe.status].key) } : null,
    isDefault,
    isCurrent,
    switchTo: () => actions.run(actions.switchTo(host, null)),
    openWindow: () => actions.run(actions.openWindow(host)),
    setDefault: () => actions.setDefault(isDefault ? 'local' : host.id),
    edit: () => actions.edit(host, null),
    remove: () => actions.remove(host, null),
  };
};
