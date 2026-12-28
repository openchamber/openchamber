import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useConfigStore } from '@/stores/useConfigStore';
import {
  getHarnessDiagnostic,
  listHarnesses,
  refreshHarness,
} from '@/lib/harness/client';
import { harnessErrorMessage } from '@/lib/harness/format';
import type {
  HarnessDiagnostic,
  HarnessInstanceConfig,
  HarnessSnapshot,
} from '@/lib/harness/types';

type HarnessDiagnosticState = {
  name: string;
  loading: boolean;
  data?: HarnessDiagnostic;
  error?: string;
};

export const useHarnessSettings = () => {
  const { t } = useI18n();
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const directory = currentDirectory || undefined;
  const [snapshots, setSnapshots] = React.useState<HarnessSnapshot[]>([]);
  const [configs, setConfigs] = React.useState<HarnessInstanceConfig[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [diagnostic, setDiagnostic] = React.useState<HarnessDiagnosticState | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [settings, response] = await Promise.all([
        loadDesktopSettings({ fresh: true }),
        listHarnesses(directory),
      ]);
      setConfigs(Array.isArray(settings?.agentHarnesses) ? settings.agentHarnesses : []);
      setSnapshots(response.harnesses);
      setError(null);
    } catch (cause) {
      setError(harnessErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [directory]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const refreshAll = async () => {
    setLoading(true);
    try {
      await Promise.all(snapshots.map((snapshot) => refreshHarness(snapshot.id, directory).catch(() => null)));
      await load();
      void useConfigStore.getState().loadProviders({ directory, source: 'harnessSettings', fresh: true });
    } catch (cause) {
      setError(harnessErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  const saveConfigs = async (next: HarnessInstanceConfig[], refreshIds: string[]): Promise<boolean> => {
    const result = await updateDesktopSettings({ agentHarnesses: next }).catch(() => ({ ok: false }));
    if (!result.ok) {
      toast.error(t('settings.common.status.saveFailed'));
      return false;
    }
    await Promise.all(refreshIds.map((id) => refreshHarness(id, directory).catch(() => null)));
    setConfigs(next);
    const response = await listHarnesses(directory);
    setSnapshots(response.harnesses);
    void useConfigStore.getState().loadProviders({ directory, source: 'harnessSettings', fresh: true });
    toast.success(t('harness.settings.saved'));
    return true;
  };

  const removeConfig = async (id: string) => {
    setBusyId(id);
    try {
      const next = configs.filter((entry) => entry.id !== id);
      await saveConfigs(next, [id]);
    } finally {
      setBusyId(null);
    }
  };

  const showDiagnostic = async (snapshot: HarnessSnapshot) => {
    setDiagnostic({ name: snapshot.label, loading: true });
    try {
      const data = await getHarnessDiagnostic(snapshot.id, directory);
      setDiagnostic({ name: snapshot.label, loading: false, data });
    } catch (cause) {
      setDiagnostic({ name: snapshot.label, loading: false, error: harnessErrorMessage(cause) });
    }
  };

  return {
    snapshots,
    configs,
    loading,
    busyId,
    error,
    setError,
    diagnostic,
    setDiagnostic,
    refreshAll,
    saveConfigs,
    removeConfig,
    showDiagnostic,
  };
};
