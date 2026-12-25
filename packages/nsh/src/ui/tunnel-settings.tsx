import { Clipboard, Image, lifecycle, openUrl, platform, signal, Text, View } from "nsh";
import type { ImageAsset } from "nsh";
import { Input } from "nsh/base";

import type { DesktopSettings } from "@/lib/desktop";
import type { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";
import type { TimeFormatPreference } from "@/stores/useUIStore";

import { currentIntlLocale, t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { DateTimeFormat, NumberFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import React from "../state/hooks/react";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { cx } from "./class-names";
import { clockStep, waitingBlink } from "./clock";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { Icon } from "./icon";
import { SETTINGS_LINK_CLASS } from "./jev-access-note";
import { Select } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import {
  SettingsChipGroup, SettingsFieldRow, SettingsSection, SettingsStackedField, SettingsGroupTitle,
  SETTINGS_FIELD_LABEL_CLASS, SETTINGS_CALLOUT_TITLE_CLASS, SETTINGS_DESCRIPTION_CLASS,
  SETTINGS_HELPER_CLASS, SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from "./settings-section";
import { Spinner } from "./spinner";
import { toast } from "./toast";

type TunnelState =
  | 'checking'
  | 'not-available'
  | 'idle'
  | 'starting'
  | 'active'
  | 'stopping'
  | 'error';

type TtlOption = { value: string; amount: number; unit: "m" | "h" | "w" | "d"; ms: number | null };
export type TunnelMode = 'quick' | 'managed-remote' | 'managed-local' | 'serve' | 'funnel';
type ApiTunnelMode = TunnelMode;

interface ManagedRemoteTunnelPreset {
  id: string;
  name: string;
  hostname: string;
}

const BOOTSTRAP_TTL_OPTIONS: TtlOption[] = [
  { value: '1800000', amount: 30, unit: 'm', ms: 30 * 60 * 1000 },
  { value: '180000', amount: 3, unit: 'm', ms: 3 * 60 * 1000 },
  { value: '7200000', amount: 2, unit: 'h', ms: 2 * 60 * 60 * 1000 },
  { value: '28800000', amount: 8, unit: 'h', ms: 8 * 60 * 60 * 1000 },
  { value: '86400000', amount: 24, unit: 'h', ms: 24 * 60 * 60 * 1000 },
];

const SESSION_TTL_OPTIONS: TtlOption[] = [
  { value: '3600000', amount: 1, unit: 'h', ms: 60 * 60 * 1000 },
  { value: '28800000', amount: 8, unit: 'h', ms: 8 * 60 * 60 * 1000 },
  { value: '43200000', amount: 12, unit: 'h', ms: 12 * 60 * 60 * 1000 },
  { value: '86400000', amount: 24, unit: 'h', ms: 24 * 60 * 60 * 1000 },
  { value: '604800000', amount: 1, unit: 'w', ms: 7 * 24 * 60 * 60 * 1000 },
  { value: '2592000000', amount: 30, unit: 'd', ms: 30 * 24 * 60 * 60 * 1000 },
];

const MANAGED_REMOTE_TUNNEL_DOC_URL = 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/';
const MANAGED_LOCAL_TUNNEL_DOC_URL = 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/configuration-file/';

type TunnelModeOption = { value: TunnelMode; labelKey: I18nKey; tooltipKey: I18nKey };

const TUNNEL_MODE_OPTIONS: TunnelModeOption[] = [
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

const FALLBACK_TUNNEL_MODES: TunnelMode[] = ['quick', 'managed-remote', 'managed-local'];

const BADGE_TONE_CLASSES = {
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

const SESSION_BADGES = {
  quick: { labelKey: 'settings.openchamber.tunnel.badge.quick', tone: 'warning' },
  'managed-remote': { labelKey: 'settings.openchamber.tunnel.badge.remote', tone: 'info' },
  'managed-local': { labelKey: 'settings.openchamber.tunnel.badge.local', tone: 'success' },
  serve: { labelKey: 'settings.openchamber.tunnel.badge.serve', tone: 'success' },
  funnel: { labelKey: 'settings.openchamber.tunnel.badge.funnel', tone: 'warning' },
} as const satisfies Record<TunnelMode, SessionBadge>;

const isTunnelMode = (value: string): value is TunnelMode => TUNNEL_MODE_OPTIONS.some((option) => option.value === value);

const MANAGED_LOCAL_CONFIG_ALLOWED_EXTENSIONS = ['.yml', '.yaml', '.json'];
const MANAGED_LOCAL_CONFIG_EXTENSION_ERROR_KEY = 'settings.openchamber.tunnel.error.invalidConfigExtension';

const hasAllowedManagedLocalConfigExtension = (filePath: string): boolean => {
  const normalized = filePath.trim().toLowerCase();
  return MANAGED_LOCAL_CONFIG_ALLOWED_EXTENSIONS.some((extension) => normalized.endsWith(extension));
};

interface TunnelInfo {
  url: string;
  connectUrl: string | null;
  bootstrapExpiresAt: number | null;
}

interface TunnelSessionRecord {
  sessionId: string;
  mode: TunnelMode | null;
  status: 'active' | 'inactive';
  inactiveReason?: string | null;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  publicUrl?: string | null;
}

export interface TunnelStatusResponse {
  active: boolean;
  enterpriseMode?: boolean;
  url: string | null;
  mode?: ApiTunnelMode;
  hasManagedRemoteTunnelToken?: boolean;
  managedRemoteTunnelHostname?: string | null;
  hasBootstrapToken?: boolean;
  bootstrapExpiresAt?: number | null;
  managedRemoteTunnelTokenPresetIds?: string[];
  managedRemoteTunnelPresets?: ManagedRemoteTunnelPreset[];
  activeTunnelMode?: ApiTunnelMode | null;
  activeSessions?: TunnelSessionRecord[];
  localPort?: number;
  policy?: string;
  ttlConfig?: {
    bootstrapTtlMs?: number | null;
    sessionTtlMs?: number;
  };
}

export interface TunnelStartResponse {
  ok?: boolean;
  error?: string;
  url?: string;
  connectUrl?: string | null;
  bootstrapExpiresAt?: number | null;
  activeTunnelMode?: ApiTunnelMode | null;
  mode?: ApiTunnelMode;
  activeSessions?: TunnelSessionRecord[];
  managedRemoteTunnelTokenPresetIds?: string[];
  localPort?: number;
  replacedTunnel?: boolean;
  revokedBootstrapCount?: number;
  invalidatedSessionCount?: number;
  approvalUrl?: string;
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

interface TunnelDependencyInstallInfo {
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

const createTunnelDependencyInstallInfo = (provider: string, clientPlatform: string, checkData?: TunnelCheckResponse): TunnelDependencyInstallInfo => {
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

const getProviderLabel = (provider: string): string => {
  if (provider === 'cloudflare') {
    return 'Cloudflare';
  }
  if (provider === 'ngrok') {
    return 'Ngrok';
  }
  if (provider === 'tailscale') {
    return 'Tailscale';
  }
  return provider;
};

function ProviderOptionLabel(props: ProviderOptionLabelProps) {
  const provider = props.provider;
  const label = getProviderLabel(provider);
  const isCloudflare = provider === 'cloudflare';
  const isNgrok = provider === 'ngrok';

  return (
    <Text class="flex-row items-center gap-2">
      <Icon name="cloud" class={cx('size-4 shrink-0', isCloudflare || isNgrok ? 'text-status-warning' : 'text-muted-foreground')} />
      <Text>{label}</Text>
    </Text>
  );
};

const httpsPortOfUrl = (url: string | undefined): number | null => {
  try {
    return url ? Number(new URL(url).port || 443) : null;
  } catch {
    return null;
  }
};

const toUiTunnelMode = (mode: string | null | undefined): TunnelMode => (mode && isTunnelMode(mode) ? mode : 'quick');

const ttlOptionValue = (options: TtlOption[], ttlMs: number | null, fallback: string) => {
  const matched = options.find((entry) => entry.ms === ttlMs);
  return matched?.value || fallback;
};

const formatInteger = (value: number) => new NumberFormat(currentIntlLocale(), { useGrouping: false }).format(value);

const formatRemaining = (remainingMs: number): string => {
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

const formatAbsoluteTime = (timestamp: number, preference: TimeFormatPreference): string => new DateTimeFormat(currentIntlLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: preference === "auto" ? undefined : preference === "12h" }).format(timestamp);

const normalizePresetHostname = (value: string): string => {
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

const sanitizePresets = (value: readonly ManagedRemoteTunnelPreset[] = []): ManagedRemoteTunnelPreset[] => {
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

type ProviderOptionLabelProps = { provider: string };

type StartTunnelRequest = {
  provider: string;
  mode: TunnelMode;
  httpsPort?: number;
  configPath?: string;
  managedRemoteTunnelPresetId?: string;
  managedRemoteTunnelPresetName?: string;
  managedRemoteTunnelHostname?: string;
  managedRemoteTunnelToken?: string;
};
export type TunnelSettingsWrite = Pick<DesktopSettings, "tunnelProvider" | "tunnelMode" | "tunnelHttpsPort" | "managedLocalTunnelConfigPath" | "managedRemoteTunnelPresets" | "managedRemoteTunnelPresetTokens" | "tunnelBootstrapTtlMs" | "tunnelSessionTtlMs">;

export type TunnelSettingsHost = {
  check: (provider?: string, signal?: AbortSignal) => Promise<TunnelCheckResponse>;
  status: (signal?: AbortSignal) => Promise<TunnelStatusResponse>;
  providers: (signal: AbortSignal) => Promise<TunnelProviderCapability[]>;
  start: (request: StartTunnelRequest) => Promise<TunnelStartResponse>;
  stop: () => Promise<void>;
  readSettings: () => ReturnType<typeof loadDesktopSettings>;
  writeSettings: (payload: TunnelSettingsWrite) => ReturnType<typeof updateDesktopSettings>;
};

export type TunnelSettingsProps = {
  host?: TunnelSettingsHost;
  runtimePort?: number | null;
  pickConfigPath?: () => Promise<string | null>;
  generateQr?: (url: string) => Promise<string | ImageAsset>;
  testID?: string;
};

const createPresetId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function TunnelSettings(props: TunnelSettingsProps) {
  const timeFormatPreference = select(useUIStore, (state) => state.timeFormatPreference);
  const timerActive = signal(false);
  const checkActive = signal(true);
  const second = clockStep(timerActive, "second");
  const blink = waitingBlink(checkActive);
  const view = useHook(() => {
    const host = props.host;
    const generateQr = props.generateQr;
    const pickConfigPath = props.pickConfigPath;
    const clientPlatform = platform.os === "macos" ? "darwin" : platform.os === "windows" ? "win32" : "linux";
    const runtimePort = props.runtimePort;
    const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
    const [state, setState] = React.useState<TunnelState>('checking');
    const checkingBlink = blink() ? "opacity-30" : "";
    const [enterpriseLocked, setEnterpriseLocked] = React.useState(false);
    const [tunnelInfo, setTunnelInfo] = React.useState<TunnelInfo | null>(null);
    const [activeTunnelMode, setActiveTunnelMode] = React.useState<TunnelMode | null>(null);
    const [qrDataUrl, setQrDataUrl] = React.useState<string | ImageAsset | null>(null);
    const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
    const [managedRemoteValidationError, setManagedRemoteValidationError] = React.useState<string | null>(null);
    const [copied, setCopied] = React.useState(false);
    const [isSavingTtl, setIsSavingTtl] = React.useState(false);
    const [isSavingMode, setIsSavingMode] = React.useState(false);
    const [tunnelProvider, setTunnelProvider] = React.useState<string>('cloudflare');
    const [dependencyInstallInfo, setDependencyInstallInfo] = React.useState<TunnelDependencyInstallInfo>(() => createTunnelDependencyInstallInfo('cloudflare', clientPlatform));
    const [providerCapabilities, setProviderCapabilities] = React.useState<TunnelProviderCapability[]>([]);
    const [tunnelMode, setTunnelMode] = React.useState<TunnelMode>('quick');
    const [httpsPort, setHttpsPort] = React.useState<number | null>(null);
    const [approvalUrl, setApprovalUrl] = React.useState<string | null>(null);
    const [managedLocalConfigPath, setManagedLocalConfigPath] = React.useState<string | null>(null);
    const [managedRemoteTunnelPresets, setManagedRemoteTunnelPresets] = React.useState<ManagedRemoteTunnelPreset[]>([]);
    const [expandedManagedRemoteTunnels, setExpandedManagedRemoteTunnels] = React.useState<ReadonlySet<string>>(() => new Set());
    const [selectedPresetId, setSelectedPresetId] = React.useState<string>('');
    const [sessionTokensByPresetId, setSessionTokensByPresetId] = React.useState<ReadonlyMap<string, string>>(() => new Map());
    const [savedTokenPresetIds, setSavedTokenPresetIds] = React.useState<Set<string>>(new Set());
    const [isAddingPreset, setIsAddingPreset] = React.useState(false);
    const [newPresetName, setNewPresetName] = React.useState('');
    const [newPresetHostname, setNewPresetHostname] = React.useState('');
    const [newPresetToken, setNewPresetToken] = React.useState('');
    const [bootstrapTtlMs, setBootstrapTtlMs] = React.useState<number | null>(30 * 60 * 1000);
    const [sessionTtlMs, setSessionTtlMs] = React.useState<number>(8 * 60 * 60 * 1000);
    const [sessionRecords, setSessionRecords] = React.useState<TunnelSessionRecord[]>([]);
    second();
    const nowTs = Date.now();
    React.useEffect(() => {
      timerActive.set(Boolean(tunnelInfo?.bootstrapExpiresAt) || sessionRecords.length > 0);
      checkActive.set(state === "checking");
    }, [state, tunnelInfo?.bootstrapExpiresAt, sessionRecords.length]);
    const [localPort, setLocalPort] = React.useState<number | null>(null);
    const managedLocalConfigExtensionError = t(MANAGED_LOCAL_CONFIG_EXTENSION_ERROR_KEY);
    const isManagedLocalConfigPathInvalid = React.useMemo(() => {
      if (!managedLocalConfigPath) {
        return false;
      }
      return !hasAllowedManagedLocalConfigExtension(managedLocalConfigPath);
    }, [managedLocalConfigPath]);

    const selectedPreset = React.useMemo(
      () => managedRemoteTunnelPresets.find((preset) => preset.id === selectedPresetId) || managedRemoteTunnelPresets[0] || null,
      [managedRemoteTunnelPresets, selectedPresetId]
    );
    const renderedSessionRecords = React.useMemo(() => {
      return sessionRecords.map((record) => {
        const isExpired = record.expiresAt <= nowTs;
        const isActive = record.status === 'active' && !isExpired;
        const remainingTextForSession = isActive
          ? formatRemaining(record.expiresAt - nowTs)
          : (record.inactiveReason === 'expired' || isExpired ? 'expired' : 'inactive');
        const inactiveLabel = remainingTextForSession === 'expired'
          ? t('settings.openchamber.tunnel.state.expired')
          : (record.inactiveReason === 'tunnel-revoked'
            ? t('settings.openchamber.tunnel.state.revoked')
            : t('settings.openchamber.tunnel.state.inactive'));

        const mode = toUiTunnelMode(record.mode);
        return {
          ...record,
          isActive,
          mode,
          remainingTextForSession,
          inactiveLabel,
        };
      });
    }, [nowTs, sessionRecords, t]);
    const bootstrapRemainingText = tunnelInfo?.bootstrapExpiresAt && tunnelInfo.bootstrapExpiresAt > nowTs
      ? formatRemaining(tunnelInfo.bootstrapExpiresAt - nowTs)
      : t('settings.openchamber.tunnel.state.expired');
    const isConnectLinkLive = React.useMemo(() => {
      if (!tunnelInfo?.connectUrl) {
        return false;
      }
      if (tunnelInfo.bootstrapExpiresAt === null) {
        return true;
      }
      return tunnelInfo.bootstrapExpiresAt > nowTs;
    }, [nowTs, tunnelInfo?.bootstrapExpiresAt, tunnelInfo?.connectUrl]);
    const suggestedConnectorPort = localPort !== null && Number.isFinite(localPort) && localPort > 0 ? localPort : runtimePort ?? null;
    const selectedProviderCapability = React.useMemo(() => {
      return providerCapabilities.find((capability) => capability.provider === tunnelProvider) ?? null;
    }, [providerCapabilities, tunnelProvider]);
    const tunnelModeOptions = React.useMemo(() => {
      const supportedModes = new Set<TunnelMode>(
        selectedProviderCapability?.modes
          ?.map((mode) => mode.key)
          .filter(isTunnelMode)
      );
      const visibleModes = supportedModes.size > 0 ? supportedModes : new Set(FALLBACK_TUNNEL_MODES);
      return TUNNEL_MODE_OPTIONS.filter((option) => visibleModes.has(option.value));
    }, [selectedProviderCapability]);
    const httpsPortOptions = selectedProviderCapability?.modes?.find((mode) => mode.key === tunnelMode)?.httpsPorts ?? null;
    const selectedHttpsPort = httpsPortOptions
      ? (httpsPort !== null && httpsPortOptions.includes(httpsPort) ? httpsPort : httpsPortOptions[0] ?? null)
      : null;
    const runningTunnelMatchesSelection = Boolean(tunnelInfo)
      && activeTunnelMode === tunnelMode
      && (selectedHttpsPort === null || httpsPortOfUrl(tunnelInfo?.url) === selectedHttpsPort);
    const isSelectedModeTunnelReady = (state === 'active' || state === 'stopping') && runningTunnelMatchesSelection;
    const willReplaceActiveTunnel = state === 'active' && Boolean(tunnelInfo) && Boolean(activeTunnelMode) && !runningTunnelMatchesSelection;
    const providerSupportsManagedModes = React.useMemo(
      () => tunnelModeOptions.some((option) => option.value === 'managed-remote' || option.value === 'managed-local'),
      [tunnelModeOptions],
    );
    const displayedDependencyInstallInfo = React.useMemo(() => {
      if (dependencyInstallInfo.provider === tunnelProvider) {
        return dependencyInstallInfo;
      }
      return createTunnelDependencyInstallInfo(tunnelProvider, clientPlatform);
    }, [dependencyInstallInfo, tunnelProvider]);
    const openExternal = React.useCallback(async (url: string) => {
      await openUrl(url);
    }, []);

    const applyDependencyCheck = React.useCallback((checkData: TunnelCheckResponse, fallbackProvider: string): boolean => {
      setDependencyInstallInfo(createTunnelDependencyInstallInfo(fallbackProvider, clientPlatform, checkData));
      return checkData.available === true;
    }, []);

    const refreshTunnelDependencyCheck = React.useCallback(async (provider: string, signal?: AbortSignal): Promise<boolean | null> => {
      try {
        if (!host) return null;
        const checkData = await host.check(provider, signal);
        if (signal?.aborted) {
          return null;
        }
        const available = applyDependencyCheck(checkData, provider);
        setState((current) => {
          if (current === 'checking' || current === 'starting' || current === 'active' || current === 'stopping') {
            return current;
          }
          return available ? 'idle' : 'not-available';
        });
        return available;
      } catch {
        return null;
      }
    }, [applyDependencyCheck, host]);

    const savedTunnelModeRef = React.useRef<TunnelMode | null>(null);

    const checkAvailabilityAndStatus = React.useCallback(async (signal: AbortSignal) => {
      try {
        if (!host) throw new Error("Tunnel runtime unavailable");
        const [checkData, statusData, loadedSettings, providers] = await Promise.all([
          host.check(undefined, signal), host.status(signal), host.readSettings(), host.providers(signal).catch(() => []),
        ]);
        if (signal.aborted) return false;
        const settingsData: DesktopSettings = loadedSettings ?? {};

        const loadedBootstrapTtl = statusData.ttlConfig?.bootstrapTtlMs === undefined
          ? (settingsData.tunnelBootstrapTtlMs === undefined ? 30 * 60 * 1000 : settingsData.tunnelBootstrapTtlMs)
          : statusData.ttlConfig.bootstrapTtlMs;
        const loadedSessionTtl = statusData.ttlConfig?.sessionTtlMs ?? settingsData.tunnelSessionTtlMs ?? 8 * 60 * 60 * 1000;

        const loadedMode: TunnelMode = savedTunnelModeRef.current ?? toUiTunnelMode(statusData.mode ?? settingsData.tunnelMode);
        const loadedProvider = settingsData.tunnelProvider ?? 'cloudflare';
        const loadedManagedLocalConfigPath = settingsData.managedLocalTunnelConfigPath ?? null;
        const dependencyAvailable = applyDependencyCheck(checkData, loadedProvider);

        const loadedPresetsFromStatus = sanitizePresets(statusData?.managedRemoteTunnelPresets);
        const loadedHostname = statusData.managedRemoteTunnelHostname ?? '';
        const presets = loadedPresetsFromStatus.length > 0
          ? loadedPresetsFromStatus
          : (loadedHostname
            ? [{
              id: `legacy-${normalizePresetHostname(loadedHostname)}`,
              name: loadedHostname,
              hostname: normalizePresetHostname(loadedHostname),
            }]
            : []);

        const selectedId = presets[0]?.id || '';

        setEnterpriseLocked(statusData.enterpriseMode === true);
        setBootstrapTtlMs(loadedBootstrapTtl);
        setSessionTtlMs(loadedSessionTtl);
        setTunnelProvider(loadedProvider);
        setProviderCapabilities(providers);
        setTunnelMode(loadedMode);
        setHttpsPort(settingsData.tunnelHttpsPort ?? null);
        setManagedLocalConfigPath(loadedManagedLocalConfigPath);
        setManagedRemoteTunnelPresets(presets);
        setSelectedPresetId(selectedId);
        setSessionRecords(statusData.activeSessions ?? []);
        setActiveTunnelMode(
          statusData.activeTunnelMode
            ? toUiTunnelMode(statusData.activeTunnelMode)
            : (statusData.active && statusData.mode ? toUiTunnelMode(statusData.mode) : null)
        );
        setSavedTokenPresetIds(new Set(statusData.managedRemoteTunnelTokenPresetIds ?? []));
        setLocalPort(statusData.localPort ?? null);

        if (statusData.active && statusData.url) {
          setTunnelInfo({
            url: statusData.url,
            connectUrl: null,
            bootstrapExpiresAt: statusData.bootstrapExpiresAt ?? null,
          });
          setState('active');
          return true;
        }

        setState(dependencyAvailable ? 'idle' : 'not-available');
        return true;
      } catch {
        if (!signal.aborted) {
          setState('error');
          setErrorMessage(t('settings.openchamber.tunnel.toast.checkAvailabilityFailed'));
        }
        return false;
      }
    }, [applyDependencyCheck, host]);

    const [hasLoaded, setHasLoaded] = React.useState(false);
    const [isReloading, setIsReloading] = React.useState(false);
    const [attempt, setAttempt] = React.useState(0);
    React.useEffect(() => {
      const controller = new AbortController();
      void checkAvailabilityAndStatus(controller.signal).then((loaded) => {
        if (controller.signal.aborted) return;
        if (loaded) setHasLoaded(true);
        setIsReloading(false);
      });
      return () => controller.abort();
    }, [attempt, checkAvailabilityAndStatus]);
    const reloadIfUnread = () => {
      if (hasLoaded) return;
      setIsReloading(true);
      setAttempt((previous) => previous + 1);
    };

    React.useEffect(() => {
      if (!tunnelInfo?.connectUrl || !generateQr) {
        setQrDataUrl(null);
        return;
      }

      let cancelled = false;
      generateQr(tunnelInfo.connectUrl).then((dataUrl) => {
        if (!cancelled) {
          setQrDataUrl(dataUrl);
        }
      }).catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
        }
      });

      return () => {
        cancelled = true;
      };
    }, [generateQr, tunnelInfo?.connectUrl]);


    React.useEffect(() => {
      if (!host || state === 'starting' || state === 'stopping' || state === 'checking') {
        return;
      }

      let cancelled = false;
      const refreshSessions = async () => {
        try {
          const statusData = await host.status();
          if (cancelled) {
            return;
          }
          setSessionRecords(statusData.activeSessions ?? []);
          setSavedTokenPresetIds(new Set(statusData.managedRemoteTunnelTokenPresetIds ?? []));
          setLocalPort(statusData.localPort ?? null);
        } catch {
          return;
        }
      };

      const timer = setInterval(() => {
        if (lifecycle() === "background") {
          return;
        }
        void refreshSessions();
      }, 5000);

      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, [state, host]);

    const saveTunnelSettings = React.useCallback(async (payload: TunnelSettingsWrite) => {
      setIsSavingMode(true);
      try {
        if (!(await host?.writeSettings(payload))?.ok) throw new Error('Tunnel settings write failed');
        if (Object.prototype.hasOwnProperty.call(payload, 'tunnelMode') && payload.tunnelMode) {
          savedTunnelModeRef.current = payload.tunnelMode;
          setTunnelMode(payload.tunnelMode);
        }
        if (payload.tunnelHttpsPort !== undefined) {
          setHttpsPort(payload.tunnelHttpsPort);
        }
        if (Object.prototype.hasOwnProperty.call(payload, 'tunnelProvider') && payload.tunnelProvider !== undefined) {
          setTunnelProvider(payload.tunnelProvider);
        }
        if (Object.prototype.hasOwnProperty.call(payload, 'managedLocalTunnelConfigPath')) {
          setManagedLocalConfigPath(payload.managedLocalTunnelConfigPath ?? null);
        }
        if (Object.prototype.hasOwnProperty.call(payload, 'managedRemoteTunnelPresets') && payload.managedRemoteTunnelPresets) {
          setManagedRemoteTunnelPresets(payload.managedRemoteTunnelPresets);
        }
        return true;
      } catch {
        toast.error(t('settings.openchamber.tunnel.toast.saveSettingsFailed'));
        return false;
      } finally {
        setIsSavingMode(false);
      }
    }, [host]);

    const saveTtlSettings = React.useCallback(async (nextBootstrapTtlMs: number | null, nextSessionTtlMs: number) => {
      setIsSavingTtl(true);
      try {
        await host?.writeSettings({
          tunnelBootstrapTtlMs: nextBootstrapTtlMs,
          tunnelSessionTtlMs: nextSessionTtlMs,
        });
      } catch {
        toast.error(t('settings.openchamber.tunnel.toast.saveTtlFailed'));
      } finally {
        setIsSavingTtl(false);
      }
    }, [host]);

    const persistManagedRemoteTunnelToken = React.useCallback(async (presetId: string, value: string) => {
      const token = value.trim();
      if (!token) {
        return;
      }

      try {
        const tokenMap = {
          ...Object.fromEntries(sessionTokensByPresetId),
          [presetId]: token,
        };
        if (!(await host?.writeSettings({ managedRemoteTunnelPresetTokens: tokenMap }))?.ok) throw new Error("Tunnel token write failed");
        setSavedTokenPresetIds((prev) => {
          const next = new Set(prev);
          next.add(presetId);
          return next;
        });
      } catch {
        toast.error(t('settings.openchamber.tunnel.toast.saveTokenFailed'));
      }
    }, [sessionTokensByPresetId, host]);

    const handleProviderChange = React.useCallback(async (provider: string) => {
      setManagedRemoteValidationError(null);
      setErrorMessage(null);
      const capability = providerCapabilities.find((entry) => entry.provider === provider);
      const defaultMode = capability?.modes?.some((mode) => mode.key === tunnelMode)
        ? tunnelMode
        : toUiTunnelMode(capability?.modes?.[0]?.key);
      if (!await saveTunnelSettings({ tunnelProvider: provider, tunnelMode: defaultMode })) return;
      void refreshTunnelDependencyCheck(provider);
    }, [providerCapabilities, refreshTunnelDependencyCheck, saveTunnelSettings, tunnelMode]);

    const handleBrowseManagedLocalConfig = React.useCallback(async () => {
      const nextPath = (await pickConfigPath?.())?.trim();
      if (!nextPath) return;
      if (!hasAllowedManagedLocalConfigExtension(nextPath)) {
        toast.error(managedLocalConfigExtensionError);
        return;
      }
      setManagedLocalConfigPath(nextPath);
      await saveTunnelSettings({ managedLocalTunnelConfigPath: nextPath });
    }, [managedLocalConfigExtensionError, pickConfigPath, saveTunnelSettings]);

    const handleManagedLocalConfigInputChange = React.useCallback((value: string) => {
      const trimmed = value.trim();
      setManagedLocalConfigPath(trimmed.length > 0 ? trimmed : null);
    }, []);

    const handleManagedLocalConfigInputBlur = React.useCallback(async () => {
      if (managedLocalConfigPath && !hasAllowedManagedLocalConfigExtension(managedLocalConfigPath)) {
        toast.error(managedLocalConfigExtensionError);
        return;
      }
      await saveTunnelSettings({ managedLocalTunnelConfigPath: managedLocalConfigPath });
    }, [managedLocalConfigExtensionError, managedLocalConfigPath, saveTunnelSettings]);

    const handleManagedLocalConfigClear = React.useCallback(async () => {
      setManagedLocalConfigPath(null);
      await saveTunnelSettings({ managedLocalTunnelConfigPath: null });
    }, [saveTunnelSettings]);

    const handleStart = React.useCallback(async () => {
      if (!host || enterpriseLocked) return;
      setErrorMessage(null);
      setApprovalUrl(null);
      setManagedRemoteValidationError(null);

      if (tunnelMode === 'managed-local' && managedLocalConfigPath && !hasAllowedManagedLocalConfigExtension(managedLocalConfigPath)) {
        setErrorMessage(managedLocalConfigExtensionError);
        toast.error(managedLocalConfigExtensionError);
        return;
      }

      setState('starting');

      try {
        let managedRemoteTunnelHostname = '';
        let managedRemoteTunnelToken = '';

        if (tunnelMode === 'managed-remote') {
          if (!selectedPreset) {
            setState('idle');
            setManagedRemoteValidationError(t('settings.openchamber.tunnel.toast.selectOrAddManagedRemoteFirst'));
            toast.error(t('settings.openchamber.tunnel.toast.selectOrAddManagedRemoteFirst'));
            return;
          }

          managedRemoteTunnelHostname = selectedPreset.hostname;
          managedRemoteTunnelToken = (sessionTokensByPresetId.get(selectedPreset.id) || '').trim();

          await saveTunnelSettings({
            tunnelMode: 'managed-remote',
            managedRemoteTunnelPresets,
          });
        }

        const request: StartTunnelRequest = {
          provider: tunnelProvider,
          mode: tunnelMode,
          httpsPort: selectedHttpsPort ?? undefined,
        };
        if (tunnelMode === 'managed-remote' && selectedPreset) {
          request.managedRemoteTunnelPresetId = selectedPreset.id;
          request.managedRemoteTunnelPresetName = selectedPreset.name;
          if (managedRemoteTunnelHostname) request.managedRemoteTunnelHostname = managedRemoteTunnelHostname;
          if (managedRemoteTunnelToken) request.managedRemoteTunnelToken = managedRemoteTunnelToken;
        }
        if (tunnelMode === 'managed-local' && managedLocalConfigPath) request.configPath = managedLocalConfigPath;
        const data = await host.start(request);

        if (!data.ok) {
          if (tunnelMode === 'managed-remote' && data.error?.includes('Managed remote tunnel token is required')) {
            setState('idle');
            setManagedRemoteValidationError(t('settings.openchamber.tunnel.toast.managedRemoteTokenRequiredBeforeStarting'));
            toast.error(t('settings.openchamber.tunnel.toast.addManagedRemoteTokenBeforeStarting'));
            return;
          }
          setState('error');
          setErrorMessage(data.error || t('settings.openchamber.tunnel.toast.startFailed'));
          setApprovalUrl(data.approvalUrl ?? null);
          toast.error(data.error || t('settings.openchamber.tunnel.toast.startFailed'));
          return;
        }

        const startedUrl = data.url ?? '';
        if (!startedUrl) {
          setState('error');
          setErrorMessage(t('settings.openchamber.tunnel.toast.startedButNoPublicUrl'));
          toast.error(t('settings.openchamber.tunnel.toast.startedButNoPublicUrl'));
          return;
        }

        setTunnelInfo({
          url: startedUrl,
          connectUrl: data.connectUrl ?? null,
          bootstrapExpiresAt: data.bootstrapExpiresAt ?? null,
        });
        setActiveTunnelMode(
          data.activeTunnelMode
            ? toUiTunnelMode(data.activeTunnelMode)
            : (data.mode ? toUiTunnelMode(data.mode) : tunnelMode)
        );
        setSessionRecords(data.activeSessions ?? []);
        if (Array.isArray(data.managedRemoteTunnelTokenPresetIds)) {
          setSavedTokenPresetIds(new Set(data.managedRemoteTunnelTokenPresetIds));
        }
        if (data.localPort !== undefined) {
          setLocalPort(data.localPort);
        }
        if (data.mode !== undefined) {
          setTunnelMode(toUiTunnelMode(data.mode));
        }
        setState('active');
        if (data.replacedTunnel) {
          const revokedBootstrapCount = data.revokedBootstrapCount ?? 0;
          const invalidatedSessionCount = data.invalidatedSessionCount ?? 0;
          if (revokedBootstrapCount === 1 && invalidatedSessionCount === 1) {
            toast.warning(t('settings.openchamber.tunnel.toast.replacedTunnelSingleSingle'));
          } else if (revokedBootstrapCount === 1) {
            toast.warning(t('settings.openchamber.tunnel.toast.replacedTunnelSingleManySessions', { invalidatedSessionCount }));
          } else if (invalidatedSessionCount === 1) {
            toast.warning(t('settings.openchamber.tunnel.toast.replacedTunnelManyLinksSingleSession', { revokedBootstrapCount }));
          } else {
            toast.warning(t('settings.openchamber.tunnel.toast.replacedTunnelManyMany', { revokedBootstrapCount, invalidatedSessionCount }));
          }
        } else {
          toast.success(t('settings.openchamber.tunnel.toast.linkReady'));
        }
      } catch {
        setState('error');
        setErrorMessage(t('settings.openchamber.tunnel.toast.startFailed'));
        toast.error(t('settings.openchamber.tunnel.toast.startFailed'));
      }
    }, [
      enterpriseLocked,
      host,
      managedLocalConfigExtensionError,
      managedRemoteTunnelPresets,
      saveTunnelSettings,
      selectedPreset,
      sessionTokensByPresetId,
      t,
      tunnelProvider,
      tunnelMode,
      managedLocalConfigPath,
      selectedHttpsPort,
    ]);

    const handleStop = React.useCallback(async () => {
      if (!host || enterpriseLocked) return;
      setState('stopping');

      try {
        await host.stop();
        const statusData = await host.status().catch(() => null);
        if (statusData) {
          setSessionRecords(statusData.activeSessions ?? []);
          setSavedTokenPresetIds(new Set(statusData.managedRemoteTunnelTokenPresetIds ?? []));
          setLocalPort(statusData.localPort ?? null);
        }
        setTunnelInfo(null);
        setActiveTunnelMode(null);
        setQrDataUrl(null);
        setState('idle');
        toast.success(t('settings.openchamber.tunnel.toast.stopped'));
      } catch {
        setState('error');
        setErrorMessage(t('settings.openchamber.tunnel.toast.stopFailed'));
        toast.error(t('settings.openchamber.tunnel.toast.stopFailed'));
      }
    }, [enterpriseLocked, host]);

    const handleCopyUrl = React.useCallback(async () => {
      if (!tunnelInfo?.connectUrl) {
        return;
      }

      try {
        if (await Clipboard.writeText(tunnelInfo.connectUrl) === "failed") throw new Error("Clipboard write failed");
        setCopied(true);
        toast.success(t('settings.openchamber.tunnel.toast.connectLinkCopied'));
        setTimeout(() => setCopied(false), 2000);
      } catch {
        toast.error(t('settings.openchamber.tunnel.toast.copyUrlFailed'));
      }
    }, [t, tunnelInfo?.connectUrl]);

    const handleBootstrapTtlChange = React.useCallback(async (value: string) => {
      const option = BOOTSTRAP_TTL_OPTIONS.find((entry) => entry.value === value);
      if (!option) {
        return;
      }
      setBootstrapTtlMs(option.ms);
      await saveTtlSettings(option.ms, sessionTtlMs);
    }, [saveTtlSettings, sessionTtlMs]);

    const handleSessionTtlChange = React.useCallback(async (value: string) => {
      const option = SESSION_TTL_OPTIONS.find((entry) => entry.value === value);
      if (!option || option.ms === null) {
        return;
      }
      setSessionTtlMs(option.ms);
      await saveTtlSettings(bootstrapTtlMs, option.ms);
    }, [bootstrapTtlMs, saveTtlSettings]);

    const handleModeChange = React.useCallback(async (value: TunnelMode) => {
      setManagedRemoteValidationError(null);
      setErrorMessage(null);
      if (state !== 'active' && state !== 'stopping' && state !== 'starting') {
        setState('idle');
      }

      await saveTunnelSettings({ tunnelMode: value });
      reloadIfUnread();
    }, [reloadIfUnread, saveTunnelSettings, state]);

    const persistSelectedPreset = React.useCallback(async (presets: ManagedRemoteTunnelPreset[]) => {
      try {
        await host?.writeSettings({
          managedRemoteTunnelPresets: presets,
        });
      } catch {
        toast.error(t('settings.openchamber.tunnel.toast.saveSelectedManagedRemoteFailed'));
      }
    }, [host]);

    const handleSelectPreset = React.useCallback((presetId: string) => {
      const preset = managedRemoteTunnelPresets.find((entry) => entry.id === presetId);
      if (!preset) {
        return;
      }

      setSelectedPresetId(preset.id);
      setManagedRemoteValidationError(null);
      void persistSelectedPreset(managedRemoteTunnelPresets);
    }, [managedRemoteTunnelPresets, persistSelectedPreset]);

    const handleSaveNewPreset = React.useCallback(async () => {
      const name = newPresetName.trim();
      const hostname = normalizePresetHostname(newPresetHostname);
      const token = newPresetToken.trim();

      if (!name) {
        toast.error(t('settings.openchamber.tunnel.toast.tunnelNameRequired'));
        return;
      }
      if (!hostname) {
        toast.error(t('settings.openchamber.tunnel.toast.managedRemoteHostnameRequired'));
        return;
      }
      if (!token) {
        toast.error(t('settings.openchamber.tunnel.toast.managedRemoteTokenRequired'));
        return;
      }

      if (managedRemoteTunnelPresets.some((preset) => preset.hostname === hostname)) {
        toast.error(t('settings.openchamber.tunnel.toast.hostnameAlreadyExists'));
        return;
      }

      const nextPreset: ManagedRemoteTunnelPreset = {
        id: createPresetId(),
        name,
        hostname,
      };
      const nextPresets = [...managedRemoteTunnelPresets, nextPreset];

      const saved = await saveTunnelSettings({
        tunnelMode: 'managed-remote',
        managedRemoteTunnelPresets: nextPresets,
        managedRemoteTunnelPresetTokens: {
          ...Object.fromEntries(sessionTokensByPresetId),
          [nextPreset.id]: token,
        },
      });
      if (!saved) return;

      setSelectedPresetId(nextPreset.id);
      setExpandedManagedRemoteTunnels((prev) => new Set([...prev, nextPreset.id]));
      setSessionTokensByPresetId((prev) => new Map(prev).set(nextPreset.id, token));
      setSavedTokenPresetIds((prev) => new Set([...prev, nextPreset.id]));
      setManagedRemoteValidationError(null);
      setIsAddingPreset(false);
      setNewPresetName('');
      setNewPresetHostname('');
      setNewPresetToken('');

      toast.success(t('settings.openchamber.tunnel.toast.managedRemoteSaved'));
    }, [managedRemoteTunnelPresets, newPresetHostname, newPresetName, newPresetToken, saveTunnelSettings, sessionTokensByPresetId]);

    const handleRemovePreset = React.useCallback(async (presetId: string) => {
      const preset = managedRemoteTunnelPresets.find((entry) => entry.id === presetId);
      if (!preset) {
        return;
      }

      const nextPresets = managedRemoteTunnelPresets.filter((entry) => entry.id !== preset.id);
      const fallbackSelectedId = nextPresets[0]?.id || '';
      const nextSelectedId = selectedPresetId === preset.id ? fallbackSelectedId : selectedPresetId;
      const nextTokenMap = Object.fromEntries(
        [...sessionTokensByPresetId]
          .filter(([id, tokenValue]) => id !== preset.id && tokenValue.trim().length > 0)
      );

      const saved = await saveTunnelSettings({
        managedRemoteTunnelPresets: nextPresets,
        managedRemoteTunnelPresetTokens: nextTokenMap,
      });
      if (!saved) return;

      setSelectedPresetId(nextSelectedId);
      setExpandedManagedRemoteTunnels((prev) => {
        const next = new Set(prev);
        next.delete(preset.id);
        return next;
      });
      setSessionTokensByPresetId((prev) => {
        const next = new Map(prev);
        next.delete(preset.id);
        return next;
      });
      setSavedTokenPresetIds((prev) => {
        const next = new Set(prev);
        next.delete(preset.id);
        return next;
      });
      setManagedRemoteValidationError(null);

      toast.success(t('settings.openchamber.tunnel.toast.managedRemoteRemoved'));
    }, [managedRemoteTunnelPresets, saveTunnelSettings, selectedPresetId, sessionTokensByPresetId, t]);

    if (state === 'checking') {
      return () => (
        <View class="flex-row items-center justify-center py-12" testID={part("checking")} accessibilityLiveRegion="polite">
          <View class={cx('h-1.5 w-1.5 rounded-full bg-foreground', checkingBlink)} accessibilityLabel={t('settings.openchamber.tunnel.state.loading')} />
        </View>
      );
    }

    if (enterpriseLocked) {
      return () => (
        <SettingsSection title={t('settings.openchamber.tunnel.title')}>
          <Text class={SETTINGS_DESCRIPTION_CLASS}>{t('settings.openchamber.tunnel.enterpriseMode')}</Text>
        </SettingsSection>
      );
    }

    const controlsBusy = !host || isSavingMode || state === 'starting' || state === 'stopping';
    const modeLabel = translate(TUNNEL_MODE_OPTIONS.find((option) => option.value === tunnelMode)?.labelKey ?? 'settings.openchamber.tunnel.option.mode.quick.label');

    return () => (
      <>
        <SettingsSection
          title={t('settings.layout.tunnel.section.setup')}
          info={(
            <View class="gap-1">
              <Text>{t('settings.openchamber.tunnel.description')}</Text>
              <Text>{t('settings.openchamber.tunnel.note.serverSideEnforced')}</Text>
              <Text>{t('settings.openchamber.tunnel.note.connectLinksOneTime')}</Text>
            </View>
          )}
          contentClass="gap-4"
        >
          {state === 'not-available' && (
            <View class="flex-row items-start gap-2 rounded-lg bg-status-warning/10 p-3">
              <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
              <View class="min-w-0 flex-1 gap-1">
                <Text class={SETTINGS_CALLOUT_TITLE_CLASS}>
                  {t('settings.openchamber.tunnel.notAvailable.dependencyNotFound', { dependency: displayedDependencyInstallInfo.dependency })}
                </Text>
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.notAvailable.installHint')}</Text>
                <Text class="block rounded bg-muted/50 px-2 py-1 font-mono text-xs leading-4 max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] text-foreground">
                  {displayedDependencyInstallInfo.installCommand}
                </Text>
              </View>
            </View>
          )}

          <View>
            <SettingsFieldRow label={t('settings.openchamber.tunnel.field.provider')} settingsItem="tunnel.provider">
              <Select
                testID={part("provider")}
                label={t('settings.openchamber.tunnel.field.provider')}
                value={tunnelProvider}
                onValueChange={(value) => void handleProviderChange(value)}
                disabled={controlsBusy}
                triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
                options={[
                  ...(providerCapabilities.length ? providerCapabilities.map((capability) => capability.provider) : ['cloudflare']).map((provider) => ({ value: provider, title: getProviderLabel(provider) })),
                  { value: '__more-soon', title: t('settings.openchamber.tunnel.option.moreProvidersSoon'), disabled: true },
                ]}
                renderOption={(option) => option.disabled ? <Text>{option.title}</Text> : <ProviderOptionLabel provider={option.value} />}
                placeholder={t('settings.openchamber.tunnel.field.providerPlaceholder')}
              />
            </SettingsFieldRow>

            <SettingsFieldRow label={t('settings.openchamber.tunnel.field.tunnelType')} settingsItem="tunnel.type">
              <SettingsChipGroup
                testID={part("modes")}
                value={tunnelMode}
                accessibilityLabel={t('settings.openchamber.tunnel.field.tunnelType')}
                onChange={(mode: string) => {
                  if (isTunnelMode(mode)) void handleModeChange(mode);
                }}
                options={tunnelModeOptions.map((option) => ({
                  value: option.value,
                  label: translate(option.labelKey),
                  tooltip: translate(option.tooltipKey),
                  disabled: controlsBusy,
                }))}
              />
            </SettingsFieldRow>

            {httpsPortOptions && selectedHttpsPort !== null && (
              <SettingsFieldRow
                label={t('settings.openchamber.tunnel.field.httpsPort')}
                info={t('settings.openchamber.tunnel.field.httpsPortInfo')}
              >
                <Select
                  testID={part("https-port")}
                  label={t('settings.openchamber.tunnel.field.httpsPort')}
                  value={String(selectedHttpsPort)}
                  onValueChange={(value) => void saveTunnelSettings({ tunnelHttpsPort: Number(value) })}
                  disabled={controlsBusy}
                  triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
                  options={httpsPortOptions.map((port) => ({ value: String(port), title: formatInteger(port) }))}
                />
              </SettingsFieldRow>
            )}
          </View>

          {tunnelMode === 'funnel' && (
            <View class="flex-row items-start gap-2 rounded-lg bg-status-warning/10 p-3">
              <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
                {t('settings.openchamber.tunnel.warning.funnelPublic')}
              </Text>
            </View>
          )}

          {tunnelMode === 'quick' && (
            <View class="flex-row items-start gap-2 rounded-lg bg-status-warning/10 p-3">
              <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
              <View class="min-w-0 shrink gap-1">
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
                  {t('settings.openchamber.tunnel.option.mode.quick.tooltip')}
                </Text>
                {providerSupportsManagedModes && (
                  <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
                    {t('settings.openchamber.tunnel.warning.quickModeReliability')}
                  </Text>
                )}
              </View>
            </View>
          )}

          {tunnelMode === 'managed-remote' && (
            <View class="flex-row flex-wrap items-baseline gap-1">
              <Text class={SETTINGS_HELPER_CLASS}>
              {t('settings.openchamber.tunnel.note.managedRemoteRequiresDomain')}</Text>
              <View role="button" focusable

                class={cx('flex-row items-center gap-1', SETTINGS_LINK_CLASS)}
                onPress={() => {
                  void openExternal(MANAGED_REMOTE_TUNNEL_DOC_URL);
                }}
              >
                <Text>{t('settings.openchamber.tunnel.actions.openManagedRemoteDocs')}</Text>
                <Icon name="external-link" class="size-3.5" />
              </View>
            </View>
          )}

          {tunnelMode === 'managed-local' && (
            <View class="flex-row flex-wrap items-baseline gap-1">
              <Text class={SETTINGS_HELPER_CLASS}>
              {t('settings.openchamber.tunnel.note.managedLocalUsesConfig')}</Text>
              <View role="button" focusable

                class={cx('flex-row items-center gap-1', SETTINGS_LINK_CLASS)}
                onPress={() => {
                  void openExternal(MANAGED_LOCAL_TUNNEL_DOC_URL);
                }}
              >
                <Text>{t('settings.openchamber.tunnel.actions.openManagedLocalDocs')}</Text>
                <Icon name="external-link" class="size-3.5" />
              </View>
            </View>
          )}

          {tunnelMode === 'managed-remote' && hasLoaded && (
            <View class="bg-surface-elevated gap-2 rounded-lg p-3">
              {suggestedConnectorPort !== null && (
                <View class="rounded-md bg-status-info-background/60 px-2 py-1.5">
                  <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-info">
                    {t('settings.openchamber.tunnel.note.cloudflareConnectorTarget')} <Text class="font-mono">http://localhost:{formatInteger(suggestedConnectorPort)}</Text>
                  </Text>
                </View>
              )}

              <View class="mb-1 flex items-center justify-between gap-3">
                <SettingsGroupTitle>{t('settings.openchamber.tunnel.section.savedManagedRemoteTunnels')}</SettingsGroupTitle>
                <Button
                  variant="ghost"
                  size="xs"
                  class="!font-normal"
                  testID={part("create")}
                    pressed={isAddingPreset}
                    onPress={() => setIsAddingPreset((prev) => !prev)}
                  disabled={state === 'starting' || state === 'stopping' || isSavingMode}
                >
                  <Icon name="add" class="size-4" />
                  <Text>{t('settings.common.actions.create')}</Text>
                </Button>
              </View>

              {managedRemoteTunnelPresets.length > 0 ? (
                <View class="bg-tile-inset overflow-hidden rounded-md">
                  {managedRemoteTunnelPresets.map((preset, index) => {
                    const rowToken = sessionTokensByPresetId.get(preset.id) || '';
                    const hasSavedToken = savedTokenPresetIds.has(preset.id);
                    const isOpen = expandedManagedRemoteTunnels.has(preset.id);

                    return (
                      <View
                        testID={part(`preset-row-${preset.id}`)}
                        class={cx(index < managedRemoteTunnelPresets.length - 1 && 'border-b border-interactive-border')}
                      >
                        <Collapsible
                          open={isOpen}
                          onOpenChange={(open) => {
                            setExpandedManagedRemoteTunnels((prev) => {
                               const next = new Set(prev);
                               if (open) next.add(preset.id);
                               else next.delete(preset.id);
                               return next;
                             });
                            if (open) {
                              void handleSelectPreset(preset.id);
                            }
                          }}
                          class="py-1.5"
                        >
                          <View class="flex-row items-start gap-2 px-3">
                            <CollapsibleTrigger
                              testID={part(`preset-${preset.id}`)}
                              accessibilityLabel={preset.name}
                              class="group flex-1 justify-start gap-2 rounded-md px-0 py-1 pe-1 text-start hover:bg-interactive-hover"
                            >
                              {isOpen
                                ? <Icon name="arrow-down-s" class="h-4 w-4 text-muted-foreground" />
                                : <Icon name="arrow-right-s" class="h-4 w-4 text-muted-foreground" />}
                              <Text class="text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] min-w-0 flex-1 truncate text-foreground">{preset.name}</Text>
                            </CollapsibleTrigger>

                            <Button
                              variant="ghost"
                              size="xs"
                              class="h-7 w-7 p-0 text-muted-foreground hover:text-status-error"
                              accessibilityLabel={t('settings.openchamber.tunnel.actions.removePresetAria', { name: preset.name })}
                              onPress={() => {
                                void handleRemovePreset(preset.id);
                              }}
                              disabled={state === 'starting' || state === 'stopping' || isSavingMode}
                            >
                              <Icon name="delete-bin" class="size-4" />
                            </Button>
                          </View>

                          <CollapsibleContent class="pt-1.5">
                            <View class="gap-1 px-3 pb-2">
                              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.field.hostnameLabel')} <Text class="font-mono">{preset.hostname}</Text></Text>
                              <Input
                                masked
                                testID={part(`token-${preset.id}`)}
                                value={rowToken}
                                onChange={({ value: nextValue }) => {
                                  setManagedRemoteValidationError(null);
                                  setSessionTokensByPresetId((prev) => new Map(prev).set(preset.id, nextValue));
                                }}
                                onBlur={() => {
                                  const tokenToSave = rowToken.trim();
                                  if (!tokenToSave) {
                                    return;
                                  }
                                  void persistManagedRemoteTunnelToken(preset.id, tokenToSave);
                                }}
                                placeholder={hasSavedToken ? t('settings.openchamber.tunnel.field.savedTokenAvailablePlaceholder') : t('settings.openchamber.tunnel.field.pasteTokenPlaceholder')}
                                submitBehavior="submit" class="h-7"
                                disabled={state === 'starting' || state === 'stopping'}
                              />
                              <View class="flex-row items-center justify-end">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  class="!font-normal"
                                  disabled={state === 'starting' || state === 'stopping' || rowToken.trim().length === 0}
                                  onPress={() => {
                                    void persistManagedRemoteTunnelToken(preset.id, rowToken);
                                  }}
                                >
                                  <Text>{t('settings.openchamber.tunnel.actions.saveToken')}</Text>
                                </Button>
                              </View>
                            </View>
                          </CollapsibleContent>
                        </Collapsible>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.empty.noManagedRemoteTunnels')}</Text>
              )}

              {isAddingPreset && (
                <View class="bg-tile-inset gap-2 rounded-md p-2">
                  <Input
                    testID={part("preset-name")}
                    value={newPresetName}
                    onChange={({ value }) => setNewPresetName(value)}
                    placeholder={t('settings.openchamber.tunnel.field.newPresetNamePlaceholder')}
                    submitBehavior="submit" class="h-7"
                    disabled={isSavingMode || state === 'starting' || state === 'stopping'}
                  />
                  <Input
                    testID={part("preset-hostname")}
                    value={newPresetHostname}
                    onChange={({ value }) => setNewPresetHostname(value)}
                    placeholder={t('settings.openchamber.tunnel.field.newPresetHostnamePlaceholder')}
                    submitBehavior="submit" class="h-7"
                    disabled={isSavingMode || state === 'starting' || state === 'stopping'}
                  />
                  <Input
                    masked
                    testID={part("preset-token")}
                    value={newPresetToken}
                    onChange={({ value }) => setNewPresetToken(value)}
                    placeholder={t('settings.openchamber.tunnel.field.newPresetTokenPlaceholder')}
                    submitBehavior="submit" class="h-7"
                    disabled={isSavingMode || state === 'starting' || state === 'stopping'}
                  />
                  {suggestedConnectorPort !== null && (
                    <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                      {t('settings.openchamber.tunnel.note.cloudflareConnectorTargetUse')} <Text class="font-mono">http://localhost:{formatInteger(suggestedConnectorPort)}</Text>.
                    </Text>
                  )}
                  <View class="flex-row items-center gap-2">
                    <Button
                      variant="ghost"
                      size="xs"
                      class="!font-normal"
                      onPress={() => {
                        void handleSaveNewPreset();
                      }}
                      disabled={isSavingMode || state === 'starting' || state === 'stopping'}
                    >
                      <Text>{t('settings.common.actions.saveChanges')}</Text>
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      class="!font-normal"
                      onPress={() => {
                        setIsAddingPreset(false);
                        setNewPresetName('');
                        setNewPresetHostname('');
                        setNewPresetToken('');
                      }}
                      disabled={isSavingMode || state === 'starting' || state === 'stopping'}
                    >
                      <Text>{t('settings.common.actions.cancel')}</Text>
                    </Button>
                  </View>
                </View>
              )}

              <View class="flex-row items-center gap-1.5">
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.note.tokensSavedPerTunnel')}</Text>
                <SettingsInfoHint>
                  {t('settings.openchamber.tunnel.tooltip.tokensSavedPath')}
                </SettingsInfoHint>
              </View>

              {!selectedPreset && managedRemoteValidationError && (
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{managedRemoteValidationError}</Text>
              )}
            </View>
          )}

          {tunnelMode === 'managed-local' && (
            <View class="bg-surface-elevated gap-2 rounded-lg p-3">
              <View class="gap-1.5">
                <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.openchamber.tunnel.field.configurationFile')}</Text>
                <View class="flex-row items-center gap-2">
                  <Input
                    testID={part("config-path")}
                    accessibilityLabel={t('settings.openchamber.tunnel.field.configurationFile')}
                    value={managedLocalConfigPath || ''}
                    onChange={({ value }) => {
                      handleManagedLocalConfigInputChange(value);
                    }}
                    onBlur={() => {
                      void handleManagedLocalConfigInputBlur();
                    }}
                    placeholder={t('settings.openchamber.tunnel.field.configurationFilePlaceholder')}
                    submitBehavior="submit" class="h-7"
                    disabled={state === 'starting' || state === 'stopping' || isSavingMode}
                  />
                  <Button
                    variant="outline"
                    size="xs"
                    class="h-7 w-7 p-0"
                    testID={part("browse")}
                    accessibilityLabel={t('settings.openchamber.tunnel.actions.browseConfigFileAria')}
                    onPress={() => {
                      void handleBrowseManagedLocalConfig();
                    }}
                    disabled={state === 'starting' || state === 'stopping' || isSavingMode}
                  >
                    <Icon name="folder" class="size-3.5" />
                  </Button>
                  {managedLocalConfigPath && (
                    <Button
                      variant="ghost"
                      size="xs"
                      class="h-7 w-7 p-0"
                      testID={part("clear")}
                      accessibilityLabel={t('settings.openchamber.tunnel.actions.clearConfigFileAria')}
                      onPress={() => {
                        void handleManagedLocalConfigClear();
                      }}
                      disabled={state === 'starting' || state === 'stopping' || isSavingMode}
                    >
                      <Icon name="close" class="size-3.5" />
                    </Button>
                  )}
                </View>
                <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                  {managedLocalConfigPath
                    ? t('settings.openchamber.tunnel.note.customConfigUsed')
                    : t('settings.openchamber.tunnel.note.defaultConfigUsed')}
                </Text>
                {isManagedLocalConfigPathInvalid && (
                  <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{managedLocalConfigExtensionError}</Text>
                )}
              </View>
            </View>
          )}

        </SettingsSection>

        <SettingsSection
          title={t('settings.layout.tunnel.section.connection')}
          settingsItem="tunnel.start"
          contentClass="gap-4"
        >
          {!isSelectedModeTunnelReady && (
            <>
              <Text class={SETTINGS_HELPER_CLASS}>
                {t('settings.openchamber.tunnel.note.startModeAndGenerateLink', { mode: modeLabel })}
              </Text>

              {tunnelMode === 'managed-remote' && (
                <SettingsFieldRow label={t('settings.openchamber.tunnel.field.managedRemoteTunnelToConnect')}>
                  <Select
                    testID={part("saved-tunnel")}
                    label={t('settings.openchamber.tunnel.field.managedRemoteTunnelToConnect')}
                    value={selectedPreset?.id ?? null}
                    onValueChange={(value) => void handleSelectPreset(value)}
                    disabled={controlsBusy || managedRemoteTunnelPresets.length <= 1}
                    triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
                    placeholder={t('settings.openchamber.tunnel.field.selectSavedTunnelPlaceholder')}
                    fitContent
                    options={managedRemoteTunnelPresets.map((preset) => ({ value: preset.id, title: preset.name }))}
                  />
                </SettingsFieldRow>
              )}

              {willReplaceActiveTunnel && (
                <View class="flex-row items-start gap-2 rounded-lg bg-status-warning-background p-3">
                  <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
                  <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
                    {t('settings.openchamber.tunnel.warning.replacesActiveTunnel')}
                  </Text>
                </View>
              )}

              <Button
                size="sm"
                class="self-start"
                testID={part("start")}
                onPress={handleStart}
                disabled={
                  state === 'starting'
                  || !host || isSavingMode || isReloading
                  || (tunnelMode === 'managed-remote' && !selectedPreset)
                  || (tunnelMode === 'managed-local' && isManagedLocalConfigPathInvalid)
                }
              >
                {state === 'starting' ? <Spinner class="size-3.5" /> : null}
                <Text>{state === 'starting'
                  ? t('settings.openchamber.tunnel.actions.startingTunnel')
                  : t('settings.openchamber.tunnel.actions.startTunnel')}</Text>
              </Button>
            </>
          )}

          {isSelectedModeTunnelReady && tunnelInfo && (
            <>
              <View class="flex-row items-center gap-2">
                <View class="size-2 shrink-0 rounded-full bg-status-success" />
                <Text class="text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{t('settings.openchamber.tunnel.state.tunnelReady')}</Text>
              </View>

              <SettingsStackedField
                label={t(activeTunnelMode === 'serve'
                  ? 'settings.openchamber.tunnel.field.tailnetUrlHint'
                  : 'settings.openchamber.tunnel.field.publicUrlHint')}
                controlClass="max-w-none"
              >
                <Text class="font-mono text-[12px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] block min-w-0 truncate rounded-md bg-tile-inset px-2 py-1.5 text-xs text-foreground" tooltip={tunnelInfo.url}>
                  {tunnelInfo.url}
                </Text>
              </SettingsStackedField>

              {isConnectLinkLive && tunnelInfo.connectUrl && (
                <View class="flex-col gap-4 @xl:flex-row @xl:items-start">
                  <SettingsStackedField
                    label={t('settings.openchamber.tunnel.field.connectLink')}
                    description={`${t('settings.openchamber.tunnel.field.expires')}: ${tunnelInfo.bootstrapExpiresAt ? bootstrapRemainingText : t('settings.openchamber.tunnel.state.never')}`}
                    descriptionPlacement="after"
                    class="min-w-0 flex-1"
                    controlClass="max-w-none"
                  >
                    <Text class="font-mono text-[12px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] block min-w-0 flex-1 truncate rounded-md bg-tile-inset px-2 py-1.5 text-xs text-foreground" tooltip={tunnelInfo.connectUrl}>
                      {tunnelInfo.connectUrl}
                    </Text>
                    <Button size="sm" variant="ghost" testID={part("copy")}
                 onPress={handleCopyUrl} class="shrink-0 gap-1.5">
                      {copied
                        ? <Icon name="check" class="size-3.5 text-status-success" />
                        : <Icon name="file-copy" class="size-3.5" />}
                      <Text>{copied ? t('settings.openchamber.tunnel.actions.copied') : t('settings.common.actions.copyAll')}</Text>
                    </Button>
                  </SettingsStackedField>

                  <View class="flex-row shrink-0 flex-col items-center gap-2 bg-surface-elevated rounded-lg p-3">
                    {qrDataUrl
                      ? <Image testID={part("qr")} src={qrDataUrl} accessibilityLabel={t('settings.openchamber.tunnel.field.connectQrAlt')} class="size-40" />
                      : <View class="size-40 rounded bg-muted/30" />}
                    <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t('settings.openchamber.tunnel.note.scanQrToConnect')}</Text>
                  </View>
                </View>
              )}

              <View class="flex-row flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  testID={part("new-link")}
                  onPress={handleStart}
                  disabled={state === 'stopping' || isSavingMode || (tunnelMode === 'managed-local' && isManagedLocalConfigPathInvalid)}
                >
                  <Icon name="restart" class="size-3.5" />
                  <Text>{t('settings.openchamber.tunnel.actions.newConnectLink')}</Text>
                </Button>

                <Button
                  size="sm"
                  variant="ghost"
                  testID={part("stop")}
                 onPress={handleStop}
                  disabled={state === 'stopping' || isSavingMode}
                  class="text-status-error"
                >
                  {state === 'stopping'
                    ? <><Spinner class="size-3.5" /><Text>{t('settings.openchamber.tunnel.actions.stopping')}</Text></>
                    : <Text>{t('settings.openchamber.tunnel.actions.stopTunnel')}</Text>}
                </Button>
              </View>
            </>
          )}

          {state === 'error' && errorMessage && (
            <View class="flex-row flex-wrap items-center gap-2">
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{errorMessage}</Text>
              {approvalUrl && (
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => {
                    void openExternal(approvalUrl);
                  }}
                >
                  <Text>{t('settings.openchamber.tunnel.actions.openTailscaleApproval')}</Text>
                  <Icon name="external-link" class="size-3.5" />
                </Button>
              )}
                <Button size="sm" variant="ghost" testID={part("retry")} disabled={!host} onPress={handleStart}><Text>{t('settings.openchamber.tunnel.actions.retry')}</Text></Button>
            </View>
          )}
        </SettingsSection>

        <SettingsSection title={t('settings.layout.tunnel.section.lifetime')} settingsItem="tunnel.ttl">
          <SettingsFieldRow label={t('settings.openchamber.tunnel.field.connectLinkTtl')}>
            <Select
              testID={part("bootstrap-ttl")}
              label={t('settings.openchamber.tunnel.field.connectLinkTtl')}
              value={ttlOptionValue(BOOTSTRAP_TTL_OPTIONS, bootstrapTtlMs, '1800000')}
              onValueChange={(value) => void handleBootstrapTtlChange(value)}
              disabled={isSavingTtl || controlsBusy}
              triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
              options={BOOTSTRAP_TTL_OPTIONS.map((option) => ({ value: option.value, title: `${formatInteger(option.amount)}${option.unit}` }))}
            />
          </SettingsFieldRow>
          <SettingsFieldRow label={t('settings.openchamber.tunnel.field.tunnelSessionTtl')}>
            <Select
              testID={part("session-ttl")}
              label={t('settings.openchamber.tunnel.field.tunnelSessionTtl')}
              value={ttlOptionValue(SESSION_TTL_OPTIONS, sessionTtlMs, '28800000')}
              onValueChange={(value) => void handleSessionTtlChange(value)}
              disabled={isSavingTtl || controlsBusy}
              triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
              options={SESSION_TTL_OPTIONS.map((option) => ({ value: option.value, title: `${formatInteger(option.amount)}${option.unit}` }))}
            />
          </SettingsFieldRow>
        </SettingsSection>

        {renderedSessionRecords.length > 0 && (
          <SettingsSection title={t('settings.openchamber.tunnel.section.redeemedAccessLinks')} contentClass="gap-1">
            {renderedSessionRecords.map((record) => {
              const badge = SESSION_BADGES[record.mode];
              const modeBadgeClass = BADGE_TONE_CLASSES[badge.tone].badge;
              const statusDotClass = record.isActive ? BADGE_TONE_CLASSES[badge.tone].dot : 'text-muted-foreground/50';
              const modeLabel = translate(badge.labelKey);

              return (
                <View
                  testID={part(`session-${record.sessionId}`)}
                  class="flex-row flex-wrap items-center gap-x-2 gap-y-1 bg-surface-elevated rounded-md px-3 py-2"
                >
                  <Icon name="checkbox-blank-circle-fill" class={cx('size-2.5 shrink-0', statusDotClass)} />
                  <Text class={cx('rounded-full px-2 py-0.5 text-[0.625rem] font-medium', modeBadgeClass)}>
                    {modeLabel}
                  </Text>
                  <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                    {t('settings.openchamber.tunnel.session.redeemedAt', { time: formatAbsoluteTime(record.createdAt, timeFormatPreference()) })}
                  </Text>
                  <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                    {record.isActive
                      ? t('settings.openchamber.tunnel.session.expiresIn', { remaining: record.remainingTextForSession })
                      : (record.inactiveLabel === t('settings.openchamber.tunnel.state.inactive')
                        ? t('settings.openchamber.tunnel.state.inactive')
                        : t('settings.openchamber.tunnel.session.inactiveWithReason', { reason: record.inactiveLabel }))}
                  </Text>
                </View>
              );
            })}
          </SettingsSection>
        )}
      </>
    );
  });
  return <View testID={props.testID}>{() => view()()}</View>;
}
