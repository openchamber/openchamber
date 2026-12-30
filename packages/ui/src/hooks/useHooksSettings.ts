import React from 'react';
import { toast } from '@/components/ui';
import { fetchHooks, HookSettingsError, saveHooks, type HookDefinition, type HookScope, type HookView, type HooksResponse } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

type HooksLoadState =
  | { status: 'loading' }
  | { status: 'failed'; reason: string }
  | { status: 'ready'; data: HooksResponse };

const LOADING: HooksLoadState = { status: 'loading' };

const useRuntimeKey = (): string => React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);

const toDefinition = (hook: HookDefinition | HookView): HookDefinition => ({
  id: hook.id,
  name: hook.name,
  event: hook.event,
  matcher: hook.matcher,
  command: hook.command,
  timeoutMs: hook.timeoutMs,
  enabled: hook.enabled,
});

export const useHooksSettings = ({
  directory,
  projectId,
}: {
  directory: string | null | undefined;
  projectId: string | null;
}) => {
  const { t } = useI18n();
  const runtimeKey = useRuntimeKey();
  const targetKey = `${runtimeKey}\u0000${directory ?? ''}\u0000${projectId ?? ''}`;
  const targetKeyRef = React.useRef(targetKey);
  targetKeyRef.current = targetKey;
  const [stored, setStored] = React.useState<{ key: string; value: HooksLoadState }>(() => ({
    key: targetKey,
    value: LOADING,
  }));
  const load = stored.key === targetKey ? stored.value : LOADING;
  const loadCountRef = React.useRef(0);
  const savingKeysRef = React.useRef<Set<string>>(new Set());
  const [savingKeys, setSavingKeys] = React.useState<readonly string[]>([]);
  const saving = savingKeys.includes(targetKey);

  const markSaving = React.useCallback((key: string, active: boolean) => {
    if (active) savingKeysRef.current.add(key);
    else savingKeysRef.current.delete(key);
    setSavingKeys([...savingKeysRef.current]);
  }, []);

  const reload = React.useCallback(async () => {
    const requestId = ++loadCountRef.current;
    const key = targetKey;
    setStored({ key, value: LOADING });
    try {
      const data = await fetchHooks({ projectId, directory });
      if (loadCountRef.current !== requestId || targetKeyRef.current !== key) return;
      setStored({ key, value: { status: 'ready', data } });
    } catch (error) {
      if (loadCountRef.current !== requestId || targetKeyRef.current !== key) return;
      setStored({
        key,
        value: { status: 'failed', reason: error instanceof Error ? error.message : String(error) },
      });
    }
  }, [directory, projectId, targetKey]);

  React.useEffect(() => {
    void reload();
    return () => { loadCountRef.current += 1; };
  }, [reload]);

  const save = React.useCallback(async ({
    scope,
    hooks,
    approveIds,
  }: {
    scope: HookScope;
    hooks: readonly (HookDefinition | HookView)[];
    approveIds?: readonly string[];
  }): Promise<boolean> => {
    if (load.status !== 'ready' || load.data.approvals.status !== 'ok' || savingKeysRef.current.has(targetKey)) return false;
    const snapshot = scope === 'global' ? load.data.global : load.data.project?.scope;
    if (snapshot?.status !== 'ok' || (scope === 'project' && projectId !== load.data.project?.id)) return false;
    const key = targetKey;
    const requestId = loadCountRef.current;
    const current = () => targetKeyRef.current === key && loadCountRef.current === requestId && getRuntimeKey() === runtimeKey;
    if (!current()) return false;
    markSaving(key, true);
    try {
      const data = await saveHooks({
        scope,
        revision: snapshot.revision,
        projectId,
        hooks: hooks.map(toDefinition),
        approveIds,
        directory,
      });
      if (!current()) return false;
      setStored({ key, value: { status: 'ready', data } });
      return true;
    } catch (error) {
      if (!current()) return false;
      const scopeLabel = t(scope === 'global' ? 'settings.hooks.scope.user' : 'settings.hooks.scope.project');
      toast.error(error instanceof HookSettingsError && error.code === 'hooks_conflict'
        ? t('settings.hooks.error.conflict', { scope: scopeLabel })
        : t('settings.hooks.error.saveFailed', { reason: error instanceof Error ? error.message : String(error) }));
      await reload();
      return false;
    } finally {
      markSaving(key, false);
    }
  }, [directory, load, markSaving, projectId, reload, runtimeKey, t, targetKey]);

  return { load, reload, saving, save };
};
