import { t } from "../lib/i18n";
import React from "../state/hooks/react";
import { toast } from "./toast";
import { hasAllowedManagedLocalConfigExtension, toUiTunnelMode, type TunnelSettingsWrite } from "./tunnel-settings-model";
import type { LoadedTunnel } from "./tunnel-settings-state";

export function useTunnelSettingsActions(tunnel: LoadedTunnel) {
  const {
    setIsSavingMode, host, savedTunnelModeRef, setTunnelMode, setHttpsPort, setTunnelProvider, setManagedLocalConfigPath,
    setManagedRemoteTunnelPresets, setIsSavingTtl, sessionTokensByPresetId, setSavedTokenPresetIds, setManagedRemoteValidationError,
    setErrorMessage, providerCapabilities, tunnelMode, refreshTunnelDependencyCheck, pickConfigPath, managedLocalConfigExtensionError,
    managedLocalConfigPath,
  } = tunnel;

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

  return {
    saveTunnelSettings, saveTtlSettings, handleProviderChange, persistManagedRemoteTunnelToken, handleManagedLocalConfigInputChange,
    handleManagedLocalConfigInputBlur, handleBrowseManagedLocalConfig, handleManagedLocalConfigClear,
  };
}

export type TunnelSettingsActions = ReturnType<typeof useTunnelSettingsActions>;
