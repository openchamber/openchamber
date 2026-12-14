import { useCallback, useEffect, useState } from "react";

import { loadDesktopSettings, updateDesktopSettings, type SettingsSyncedDetail } from "@/lib/persistence";
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";

const SETTINGS_SYNCED = "openchamber:settings-synced";

export const useOutboundProxyAvailability = () => {
  const [supportedOnCurrentHost, setSupportedOnCurrentHost] = useState<(() => boolean) | null>(null);
  useEffect(() => {
    let active = true;
    const readCapability = () => {
      const isCurrent = captureRuntimeInstance();
      setSupportedOnCurrentHost(null);
      void loadDesktopSettings().then((settings) => {
        if (active && isCurrent() && settings?.outboundProxySupported === true) {
          setSupportedOnCurrentHost(() => isCurrent);
        }
      });
    };
    const unsubscribe = subscribeRuntimeEndpointChanged(readCapability);
    readCapability();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return supportedOnCurrentHost?.() === true;
};

export const useOutboundProxySetting = () => {
  const [{ saved, draft }, setProxy] = useState<{ saved: string | null; draft: string }>({ saved: null, draft: "" });
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    let synced = false;
    const isCurrentHost = captureRuntimeInstance();
    const applySavedUrl = (url: string) => {
      setProxy((previous) => ({
        saved: url,
        draft: previous.draft === (previous.saved ?? "") ? url : previous.draft,
      }));
      setLoadFailed(false);
    };
    const onSettingsSynced = (event: Event) => {
      if (!isCurrentHost() || !(event instanceof CustomEvent)) return;
      // SAFETY: packages/ui's dispatchSettingsSynced is the only sender of this event and sends a SettingsSyncedDetail.
      const { settings } = event.detail as SettingsSyncedDetail;
      synced = true;
      applySavedUrl(settings.outboundProxyUrl ?? "");
    };
    addEventListener(SETTINGS_SYNCED, onSettingsSynced);
    void loadDesktopSettings().then((settings) => {
      if (!current || synced || !isCurrentHost()) return;
      if (settings?.outboundProxySupported !== true) {
        setLoadFailed(true);
        return;
      }
      applySavedUrl(settings.outboundProxyUrl ?? "");
    }).catch(() => { if (current && !synced && isCurrentHost()) setLoadFailed(true); });
    return () => {
      current = false;
      removeEventListener(SETTINGS_SYNCED, onSettingsSynced);
    };
  }, []);

  const setDraft = (value: string) => setProxy((previous) => ({ ...previous, draft: value }));

  const save = useCallback(async (value: string): Promise<boolean> => {
    const isCurrent = captureRuntimeInstance();
    setSaving(true);
    try {
      const { ok } = await updateDesktopSettings({ outboundProxyUrl: value });
      if (!ok || !isCurrent()) return false;
      const url = value ? new URL(value).origin : "";
      setProxy({ saved: url, draft: url });
      return true;
    } finally {
      setSaving(false);
    }
  }, []);

  return { saved, draft, setDraft, loadFailed, saving, save };
};
