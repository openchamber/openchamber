import { lifecycle, platform, type ImageAsset, type Signal } from "nsh";

import type { DesktopSettings } from "@/lib/desktop";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import React from "../state/hooks/react";
import type { TunnelSettingsProps } from "./tunnel-settings";
import {
  createTunnelDependencyInstallInfo,
  FALLBACK_TUNNEL_MODES,
  formatRemaining,
  hasAllowedManagedLocalConfigExtension,
  httpsPortOfUrl,
  isTunnelMode,
  MANAGED_LOCAL_CONFIG_EXTENSION_ERROR_KEY,
  normalizePresetHostname,
  sanitizePresets,
  toUiTunnelMode,
  TUNNEL_MODE_OPTIONS,
  type ManagedRemoteTunnelPreset,
  type TunnelCheckResponse,
  type TunnelDependencyInstallInfo,
  type TunnelInfo,
  type TunnelMode,
  type TunnelProviderCapability,
  type TunnelSessionRecord,
  type TunnelState,
} from "./tunnel-settings-model";

export function useTunnelState(props: TunnelSettingsProps, blink: () => boolean, second: () => number, timerActive: Signal<boolean>, checkActive: Signal<boolean>) {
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

  return {
    setIsSavingMode, host, savedTunnelModeRef, setTunnelMode, setHttpsPort, setTunnelProvider, setManagedLocalConfigPath,
    setManagedRemoteTunnelPresets, setIsSavingTtl, sessionTokensByPresetId, setSavedTokenPresetIds, setManagedRemoteValidationError,
    setErrorMessage, providerCapabilities, tunnelMode, refreshTunnelDependencyCheck, pickConfigPath, managedLocalConfigExtensionError,
    managedLocalConfigPath, enterpriseLocked, setApprovalUrl, setState, selectedPreset, managedRemoteTunnelPresets, tunnelProvider,
    selectedHttpsPort, setTunnelInfo, setActiveTunnelMode, setSessionRecords, setLocalPort, setQrDataUrl, tunnelInfo, setCopied,
    setBootstrapTtlMs, sessionTtlMs, setSessionTtlMs, bootstrapTtlMs, state, reloadIfUnread, setSelectedPresetId, newPresetName,
    newPresetHostname, newPresetToken, setExpandedManagedRemoteTunnels, setSessionTokensByPresetId, setIsAddingPreset,
    setNewPresetName, setNewPresetHostname, setNewPresetToken, selectedPresetId, part, checkingBlink, isSavingMode,
    displayedDependencyInstallInfo, tunnelModeOptions, httpsPortOptions, providerSupportsManagedModes, openExternal, hasLoaded,
    suggestedConnectorPort, isAddingPreset, savedTokenPresetIds, expandedManagedRemoteTunnels, managedRemoteValidationError,
    isManagedLocalConfigPathInvalid, isSelectedModeTunnelReady, willReplaceActiveTunnel, isReloading, activeTunnelMode,
    isConnectLinkLive, bootstrapRemainingText, copied, qrDataUrl, errorMessage, approvalUrl, isSavingTtl, renderedSessionRecords,
  };
}

export type LoadedTunnel = ReturnType<typeof useTunnelState>;
