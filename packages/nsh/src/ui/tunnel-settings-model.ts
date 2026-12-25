import type { DesktopSettings } from "@/lib/desktop";
import type { TimeFormatPreference } from "@/stores/useUIStore";

import { currentIntlLocale, type I18nKey } from "../lib/i18n";
import { DateTimeFormat, NumberFormat } from "../lib/i18n/intl";

export type TunnelState =
  | 'checking'
  | 'not-available'
  | 'idle'
  | 'starting'
  | 'active'
  | 'stopping'
  | 'error';
export type TunnelMode = 'quick' | 'managed-remote' | 'managed-local' | 'serve' | 'funnel';
export interface ManagedRemoteTunnelPreset {
  id: string;
  name: string;
  hostname: string;
}
type TunnelModeOption = { value: TunnelMode; labelKey: I18nKey; tooltipKey: I18nKey };

export const TUNNEL_MODE_OPTIONS: TunnelModeOption[] = [
  {
    value: 'quick',
    labelKey: 'settings.openchamber.tunnel.option.mode.quick.label',
    tooltipKey: 'settings.openchamber.tunnel.option.mode.quick.tooltip',
  },
  {
    value: 'managed-remote',
    labelKey: 'settings.openchamber.tunnel.option.mode.managedRemote.label',
    tooltipKey: 'settings.openchamber.tunnel.option.mode.managedRemote.tooltip',
  },
  {
    value: 'managed-local',
    labelKey: 'settings.openchamber.tunnel.option.mode.managedLocal.label',
    tooltipKey: 'settings.openchamber.tunnel.option.mode.managedLocal.tooltip',
  },
  {
    value: 'serve',
    labelKey: 'settings.openchamber.tunnel.option.mode.serve.label',
    tooltipKey: 'settings.openchamber.tunnel.option.mode.serve.tooltip',
  },
  {
    value: 'funnel',
    labelKey: 'settings.openchamber.tunnel.option.mode.funnel.label',
    tooltipKey: 'settings.openchamber.tunnel.option.mode.funnel.tooltip',
  },
];

export const FALLBACK_TUNNEL_MODES: TunnelMode[] = ['quick', 'managed-remote', 'managed-local'];
export const isTunnelMode = (value: string): value is TunnelMode => TUNNEL_MODE_OPTIONS.some((option) => option.value === value);

const MANAGED_LOCAL_CONFIG_ALLOWED_EXTENSIONS = ['.yml', '.yaml', '.json'];
export const MANAGED_LOCAL_CONFIG_EXTENSION_ERROR_KEY = 'settings.openchamber.tunnel.error.invalidConfigExtension';

export const hasAllowedManagedLocalConfigExtension = (filePath: string): boolean => {
  const normalized = filePath.trim().toLowerCase();
  return MANAGED_LOCAL_CONFIG_ALLOWED_EXTENSIONS.some((extension) => normalized.endsWith(extension));
};

export interface TunnelInfo {
  url: string;
  connectUrl: string | null;
  bootstrapExpiresAt: number | null;
}

export interface TunnelSessionRecord {
  sessionId: string;
  mode: TunnelMode | null;
  status: 'active' | 'inactive';
  inactiveReason?: string | null;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  publicUrl?: string | null;
}
interface TunnelProviderModeDescriptor {
  key: TunnelMode;
  label: string;
  httpsPorts?: number[];
}

export interface TunnelProviderCapability {
  provider: string;
  modes?: TunnelProviderModeDescriptor[];
}

export interface TunnelCheckResponse {
  available?: boolean;
  provider?: string | null;
  version?: string | null;
  dependency?: string | null;
  installCommand?: string | null;
  platform?: string | null;
}

export interface TunnelDependencyInstallInfo {
  provider: string;
  dependency: string;
  installCommand: string;
}

const getProviderDependencyName = (provider: string): string => {
  if (provider === 'ngrok' || provider === 'tailscale') {
    return provider;
  }
  return 'cloudflared';
};

const getFallbackInstallCommand = (provider: string, platform: string): string => {
  if (provider === 'ngrok') {
    if (platform === 'win32') {
      return 'winget install ngrok -s msstore';
    }
    if (platform === 'darwin') {
      return 'brew install ngrok';
    }
    return 'https://ngrok.com/download';
  }

  if (provider === 'tailscale') {
    return 'https://tailscale.com/download';
  }

  if (platform === 'win32') {
    return 'winget install --id Cloudflare.cloudflared';
  }
  if (platform === 'darwin') {
    return 'brew install cloudflared';
  }
  return 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/';
};

export const createTunnelDependencyInstallInfo = (provider: string, clientPlatform: string, checkData?: TunnelCheckResponse): TunnelDependencyInstallInfo => {
  const responseProvider = checkData?.provider?.trim()
    ? checkData.provider.trim().toLowerCase()
    : provider;
  const dependency = checkData?.dependency?.trim()
    ? checkData.dependency.trim()
    : getProviderDependencyName(responseProvider);
  const platform = checkData?.platform?.trim()
    ? checkData.platform.trim()
    : clientPlatform;
  const installCommand = checkData?.installCommand?.trim()
    ? checkData.installCommand.trim()
    : getFallbackInstallCommand(responseProvider, platform);

  return {
    provider: responseProvider,
    dependency,
    installCommand,
  };
};
export const httpsPortOfUrl = (url: string | undefined): number | null => {
  try {
    return url ? Number(new URL(url).port || 443) : null;
  } catch {
    return null;
  }
};

export const toUiTunnelMode = (mode: string | null | undefined): TunnelMode => (mode && isTunnelMode(mode) ? mode : 'quick');
export const formatInteger = (value: number) => new NumberFormat(currentIntlLocale(), { useGrouping: false }).format(value);

export const formatRemaining = (remainingMs: number): string => {
  const safeMs = Math.max(0, remainingMs);
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${formatInteger(hours)}h ${formatInteger(minutes)}m`;
  }
  if (minutes > 0) {
    return `${formatInteger(minutes)}m ${formatInteger(seconds)}s`;
  }
  return `${formatInteger(seconds)}s`;
};
export const normalizePresetHostname = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  try {
    const parsed = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`);
    return parsed.hostname.trim().toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
};

export const sanitizePresets = (value: readonly ManagedRemoteTunnelPreset[] = []): ManagedRemoteTunnelPreset[] => {
  const seenIds = new Set<string>();
  const seenHosts = new Set<string>();
  const result: ManagedRemoteTunnelPreset[] = [];

  for (const entry of value) {
    const id = entry.id.trim();
    const name = entry.name.trim();
    const hostname = normalizePresetHostname(entry.hostname);
    if (!id || !name || !hostname) {
      continue;
    }
    if (seenIds.has(id) || seenHosts.has(hostname)) {
      continue;
    }
    seenIds.add(id);
    seenHosts.add(hostname);
    result.push({ id, name, hostname });
  }

  return result;
};

export type TunnelSettingsWrite = Pick<DesktopSettings, "tunnelProvider" | "tunnelMode" | "tunnelHttpsPort" | "managedLocalTunnelConfigPath" | "managedRemoteTunnelPresets" | "managedRemoteTunnelPresetTokens" | "tunnelBootstrapTtlMs" | "tunnelSessionTtlMs">;

export type TtlOption = { value: string; amount: number; unit: "m" | "h" | "w" | "d"; ms: number | null };
export const BOOTSTRAP_TTL_OPTIONS: TtlOption[] = [
  { value: '1800000', amount: 30, unit: 'm', ms: 30 * 60 * 1000 },
  { value: '180000', amount: 3, unit: 'm', ms: 3 * 60 * 1000 },
  { value: '7200000', amount: 2, unit: 'h', ms: 2 * 60 * 60 * 1000 },
  { value: '28800000', amount: 8, unit: 'h', ms: 8 * 60 * 60 * 1000 },
  { value: '86400000', amount: 24, unit: 'h', ms: 24 * 60 * 60 * 1000 },
];

export const SESSION_TTL_OPTIONS: TtlOption[] = [
  { value: '3600000', amount: 1, unit: 'h', ms: 60 * 60 * 1000 },
  { value: '28800000', amount: 8, unit: 'h', ms: 8 * 60 * 60 * 1000 },
  { value: '43200000', amount: 12, unit: 'h', ms: 12 * 60 * 60 * 1000 },
  { value: '86400000', amount: 24, unit: 'h', ms: 24 * 60 * 60 * 1000 },
  { value: '604800000', amount: 1, unit: 'w', ms: 7 * 24 * 60 * 60 * 1000 },
  { value: '2592000000', amount: 30, unit: 'd', ms: 30 * 24 * 60 * 60 * 1000 },
];
export type StartTunnelRequest = {
  provider: string;
  mode: TunnelMode;
  httpsPort?: number;
  configPath?: string;
  managedRemoteTunnelPresetId?: string;
  managedRemoteTunnelPresetName?: string;
  managedRemoteTunnelHostname?: string;
  managedRemoteTunnelToken?: string;
};
export const createPresetId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const BADGE_TONE_CLASSES = {
  warning: {
    badge: 'border-status-warning-border bg-status-warning-background text-status-warning',
    dot: 'text-status-warning',
  },
  info: {
    badge: 'border-status-info-border bg-status-info-background text-status-info',
    dot: 'text-status-info',
  },
  success: {
    badge: 'border-status-success-border bg-status-success-background text-status-success',
    dot: 'text-status-success',
  },
};

type SessionBadge = { labelKey: I18nKey; tone: keyof typeof BADGE_TONE_CLASSES };

export const SESSION_BADGES = {
  quick: { labelKey: 'settings.openchamber.tunnel.badge.quick', tone: 'warning' },
  'managed-remote': { labelKey: 'settings.openchamber.tunnel.badge.remote', tone: 'info' },
  'managed-local': { labelKey: 'settings.openchamber.tunnel.badge.local', tone: 'success' },
  serve: { labelKey: 'settings.openchamber.tunnel.badge.serve', tone: 'success' },
  funnel: { labelKey: 'settings.openchamber.tunnel.badge.funnel', tone: 'warning' },
} as const satisfies Record<TunnelMode, SessionBadge>;
export const formatAbsoluteTime = (timestamp: number, preference: TimeFormatPreference): string => new DateTimeFormat(currentIntlLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: preference === "auto" ? undefined : preference === "12h" }).format(timestamp);
