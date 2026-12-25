import { Clipboard } from "nsh";

import { t } from "../lib/i18n";
import React from "../state/hooks/react";
import { toast } from "./toast";
import type { TunnelSettingsActions } from "./tunnel-settings-actions";
import {
  BOOTSTRAP_TTL_OPTIONS,
  createPresetId,
  hasAllowedManagedLocalConfigExtension,
  normalizePresetHostname,
  SESSION_TTL_OPTIONS,
  toUiTunnelMode,
  type ManagedRemoteTunnelPreset,
  type StartTunnelRequest,
  type TunnelMode,
} from "./tunnel-settings-model";
import type { LoadedTunnel } from "./tunnel-settings-state";

export function useTunnelRunActions(tunnel: LoadedTunnel, settings: TunnelSettingsActions) {
  const {
    host, enterpriseLocked, setErrorMessage, setApprovalUrl, setManagedRemoteValidationError, tunnelMode, managedLocalConfigPath,
    managedLocalConfigExtensionError, setState, selectedPreset, sessionTokensByPresetId, managedRemoteTunnelPresets, tunnelProvider,
    selectedHttpsPort, setTunnelInfo, setActiveTunnelMode, setSessionRecords, setSavedTokenPresetIds, setLocalPort, setTunnelMode,
    setQrDataUrl, tunnelInfo, setCopied, setBootstrapTtlMs, sessionTtlMs, setSessionTtlMs, bootstrapTtlMs, state, reloadIfUnread,
    setSelectedPresetId, newPresetName, newPresetHostname, newPresetToken, setExpandedManagedRemoteTunnels, setSessionTokensByPresetId,
    setIsAddingPreset, setNewPresetName, setNewPresetHostname, setNewPresetToken, selectedPresetId,
  } = tunnel;
  const { saveTunnelSettings, saveTtlSettings } = settings;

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

  return {
    handleModeChange, handleSelectPreset, handleRemovePreset, handleSaveNewPreset, handleStart, handleCopyUrl, handleStop,
    handleBootstrapTtlChange, handleSessionTtlChange,
  };
}

export type TunnelRunActions = ReturnType<typeof useTunnelRunActions>;
