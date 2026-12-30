import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsMachineTarget } from '@/components/sections/shared/SettingsMachineTarget';
import { getRuntimeKey } from '@/lib/runtime-switch';
import {
  SettingsChipGroup,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
  SETTINGS_FIELD_LABEL_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_NUMBER_UNIT_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { SettingsProjectSelector } from '@/components/sections/shared/SettingsProjectSelector';
import { SettingsCardChip, SettingsCardPill } from '@/components/sections/shared/SettingsCards';
import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSettingsTarget } from '@/lib/settings/machine-target';
import { cn } from '@/lib/utils';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useHooksSettings } from '@/hooks/useHooksSettings';
import { useTargetScopedState } from '@/hooks/useTargetScopedState';
import { useI18n, type I18nKey } from '@/lib/i18n';
import {
  HOOK_EVENT_NAMES,
  createHookId,
  type HookDefinition,
  type HookEventInfo,
  type HookEventName,
  type HookMatcherTarget,
  type HookScope,
  type HookScopeState,
  type HookView,
} from '@/lib/hooks';

const EVENT_DESCRIPTION_KEYS = {
  UserPromptSubmit: 'settings.hooks.event.UserPromptSubmit.description',
  PreToolUse: 'settings.hooks.event.PreToolUse.description',
  PostToolUse: 'settings.hooks.event.PostToolUse.description',
  PermissionRequest: 'settings.hooks.event.PermissionRequest.description',
  PreCompact: 'settings.hooks.event.PreCompact.description',
  SessionStart: 'settings.hooks.event.SessionStart.description',
  SubagentStart: 'settings.hooks.event.SubagentStart.description',
  Interrupt: 'settings.hooks.event.Interrupt.description',
  SessionEnd: 'settings.hooks.event.SessionEnd.description',
  Stop: 'settings.hooks.event.Stop.description',
  ModelRequest: 'settings.hooks.event.ModelRequest.description',
  ModelResolve: 'settings.hooks.event.ModelResolve.description',
} as const satisfies Record<HookEventName, I18nKey>;

const MATCHER_TARGET_KEYS = {
  agent: 'settings.hooks.matcherTarget.agent',
  tool: 'settings.hooks.matcherTarget.tool',
  permissionAction: 'settings.hooks.matcherTarget.permissionAction',
  model: 'settings.hooks.matcherTarget.model',
  reason: 'settings.hooks.matcherTarget.reason',
} as const satisfies Record<HookMatcherTarget, I18nKey>;

const HOOK_EVENT_NAME_SET: ReadonlySet<string> = new Set(HOOK_EVENT_NAMES);

const isHookEventName = (value: string): value is HookEventName => HOOK_EVENT_NAME_SET.has(value);

interface HookDraft {
  id: string;
  name: string;
  event: HookEventName;
  matcher: string;
  command: string;
  timeoutSeconds: string;
  enabled: boolean;
}

const newDraft = (): HookDraft => ({
  id: createHookId(),
  name: '',
  event: 'PreToolUse',
  matcher: '',
  command: '',
  timeoutSeconds: '60',
  enabled: true,
});

const draftOf = (hook: HookView): HookDraft => ({
  id: hook.id,
  name: hook.name,
  event: hook.event,
  matcher: hook.matcher,
  command: hook.command,
  timeoutSeconds: String(Number((hook.timeoutMs / 1000).toFixed(3))),
  enabled: hook.enabled,
});

const hookPackageName = (hook: HookView): string | null => {
  const match = hook.name.trim().match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (!match) return null;
  const name = match[1]?.trim();
  const suffix = match[2]?.trim();
  if (!name || !suffix || !isHookEventName(suffix)) return null;
  return name;
};

const HookEditorDialog: React.FC<{
  hook: HookView | null;
  events: readonly HookEventInfo[];
  scopeLabel: React.ReactNode;
  saving: boolean;
  saveBlocked: React.ReactElement | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (hook: HookDefinition) => Promise<boolean>;
}> = ({ hook, events, scopeLabel, saving, saveBlocked, onOpenChange, onSubmit }) => {
  const { t } = useI18n();
  const [draft, setDraft] = React.useState<HookDraft>(() => (hook ? draftOf(hook) : newDraft()));
  const [error, setError] = React.useState<string | null>(null);

  const selectedEvent = events.find((entry) => entry.event === draft.event);
  const matcherDescription = selectedEvent?.matcherTarget
    ? t('settings.hooks.editor.matcherHint', { target: t(MATCHER_TARGET_KEYS[selectedEvent.matcherTarget]) })
    : t('settings.hooks.editor.matcherHintNone');

  const handleSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (saving || saveBlocked) return;
    const name = draft.name.trim();
    if (!name) {
      setError(t('settings.hooks.validation.nameRequired'));
      return;
    }
    const command = draft.command.trim();
    if (!command) {
      setError(t('settings.hooks.validation.commandRequired'));
      return;
    }
    const matcher = draft.matcher.trim();
    if (matcher) {
      try {
        new RegExp(matcher);
      } catch {
        setError(t('settings.hooks.validation.matcherInvalid'));
        return;
      }
    }
    const timeoutRaw = draft.timeoutSeconds.trim();
    const timeoutSeconds = /^\d+(?:\.\d{1,3})?$/.test(timeoutRaw) ? Number(timeoutRaw) : Number.NaN;
    const timeoutMs = Math.round(timeoutSeconds * 1000);
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300_000) {
      setError(t('settings.hooks.validation.timeoutInvalid'));
      return;
    }
    setError(null);
    const saved = await onSubmit({
      id: draft.id,
      name,
      event: draft.event,
      matcher,
      command,
      timeoutMs,
      enabled: draft.enabled,
    });
    if (saved) onOpenChange(false);
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{hook ? t('settings.hooks.editor.editTitle') : t('settings.hooks.editor.newTitle')}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{scopeLabel}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
        >
          <SettingsStackedField
            label={<label htmlFor="hook-editor-name">{t('settings.hooks.editor.name')}</label>}
            controlClassName="w-full max-w-none"
          >
            <Input
              id="hook-editor-name"
              value={draft.name}
              disabled={saving}
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              placeholder={t('settings.hooks.editor.name')}
            />
          </SettingsStackedField>

          <SettingsStackedField
            label={<label htmlFor="hook-editor-event">{t('settings.hooks.editor.event')}</label>}
            controlClassName="w-full max-w-none flex-col items-stretch gap-2.5"
          >
            <Select
              value={draft.event}
              disabled={saving}
              onValueChange={(value) => {
                if (isHookEventName(value)) setDraft((current) => ({ ...current, event: value }));
              }}
            >
              <SelectTrigger id="hook-editor-event" className="w-full" aria-label={t('settings.hooks.editor.event')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {events.map((entry) => (
                  <SelectItem key={entry.event} value={entry.event}>{entry.event}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedEvent ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {selectedEvent.experimental ? <SettingsCardChip>{t('settings.hooks.badge.experimental')}</SettingsCardChip> : null}
                  {selectedEvent.blocking
                    ? <SettingsCardChip>{t('settings.hooks.badge.canBlock')}</SettingsCardChip>
                    : <SettingsCardChip>{t('settings.hooks.badge.observeOnly')}</SettingsCardChip>}
                </div>
                <p className={SETTINGS_HELPER_CLASS} dir="auto">{t(EVENT_DESCRIPTION_KEYS[draft.event])}</p>
              </div>
            ) : null}
          </SettingsStackedField>

          <SettingsStackedField
            label={<label htmlFor="hook-editor-matcher">{t('settings.hooks.editor.matcher')}</label>}
            description={matcherDescription}
            controlClassName="w-full max-w-none"
          >
            <Input
              id="hook-editor-matcher"
              value={draft.matcher}
              disabled={saving}
              onChange={(event) => setDraft((current) => ({ ...current, matcher: event.target.value }))}
              className="font-mono"
            />
          </SettingsStackedField>

          <div className="space-y-2">
            <label htmlFor="hook-editor-command" className={SETTINGS_FIELD_LABEL_CLASS}>
              {t('settings.hooks.editor.command')}
            </label>
            <p className={SETTINGS_HELPER_CLASS} dir="auto">{t('settings.hooks.editor.contractHint')}</p>
            <Textarea
              id="hook-editor-command"
              value={draft.command}
              disabled={saving}
              onChange={(event) => setDraft((current) => ({ ...current, command: event.target.value }))}
              rows={5}
              className="font-mono typography-meta min-h-[120px]"
              spellCheck={false}
              data-bwignore="true"
              data-1p-ignore="true"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 @xl:grid-cols-2">
            <SettingsStackedField
              label={<label htmlFor="hook-editor-timeout">{t('settings.hooks.editor.timeout')}</label>}
              description={t('settings.hooks.editor.timeoutHint')}
              controlClassName="w-full max-w-none"
            >
              <div className="flex items-center gap-2">
                <Input
                  id="hook-editor-timeout"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={300}
                  step={0.001}
                  inputSize="compact"
                  value={draft.timeoutSeconds}
                  disabled={saving}
                  onChange={(event) => setDraft((current) => ({ ...current, timeoutSeconds: event.target.value }))}
                  className="w-24"
                />
                <span className={SETTINGS_NUMBER_UNIT_CLASS}>{t('settings.hooks.editor.timeoutUnit')}</span>
              </div>
            </SettingsStackedField>

            <div className="flex items-end pb-1">
              <SettingsCheckboxRow
                checked={draft.enabled}
                disabled={saving}
                onChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
                label={t('settings.hooks.editor.enabled')}
                description={t('settings.hooks.editor.enabledInfo')}
                ariaLabel={t('settings.hooks.editor.enabled')}
              />
            </div>
          </div>

          {saveBlocked ?? (error ? (
            <p role="alert" className="typography-meta text-[var(--status-error)]">{error}</p>
          ) : null)}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              {t('settings.common.actions.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving || saveBlocked !== null}>
              {hook ? t('settings.common.actions.saveChanges') : t('settings.common.actions.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const HooksPage: React.FC = () => {
  const target = useSettingsTarget('opencode');
  const directory = target.routeDirectory;
  const settingsDirectory = target.directory;
  const node = useNodesStore((state) => (target.machine ? state.nodes.get(target.machine) : undefined));
  const projects = useProjectsStore((state) => state.projects);
  const projectId = React.useMemo(() => {
    if (!node) return projects.find((entry) => entry.path === settingsDirectory)?.id ?? null;
    const owner = node.projects.find((entry) => (
      entry.directory === settingsDirectory
      || (settingsDirectory && entry.worktrees.includes(settingsDirectory))
    ));
    return owner?.projectId ?? null;
  }, [node, projects, settingsDirectory]);
  const canSelectProject = target.directories.length > 0 || Boolean(target.directory);

  const scopeKey = JSON.stringify([getRuntimeKey(), target.machine, Boolean(projectId)]);
  const [scope, setScope] = useTargetScopedState<HookScope>(scopeKey, 'global');
  return (
    <SettingsMachineTarget area="opencode" scope="checkout">
      <HooksSettings
        key={projectId}
        directory={directory}
        projectId={projectId}
        canSelectProject={canSelectProject}
        activeScope={scope}
        setScope={setScope}
      />
    </SettingsMachineTarget>
  );
};

const HooksSettings: React.FC<{
  directory: string | null;
  projectId: string | null;
  canSelectProject: boolean;
  activeScope: HookScope;
  setScope: (scope: HookScope) => void;
}> = ({ directory, projectId, canSelectProject, activeScope, setScope }) => {
  const { t } = useI18n();
  const { load, reload, saving: busy, save } = useHooksSettings({ directory, projectId });
  const [editor, setEditor] = useTargetScopedState<{ hook: HookView | null; revision: string } | null>(activeScope, null);
  const [deleteTarget, setDeleteTarget] = useTargetScopedState<HookView | null>(activeScope, null);
  const [approveTarget, setApproveTarget] = useTargetScopedState<HookView | 'all' | null>(activeScope, null);

  const hooksData = load.status === 'ready' ? load.data : null;
  const scopeState: HookScopeState | null = hooksData
    ? activeScope === 'project'
      ? hooksData.project?.scope ?? null
      : hooksData.global
    : null;
  const scopeHooks = React.useMemo(
    () => (scopeState?.status === 'ok' ? scopeState.hooks : []),
    [scopeState],
  );
  const unapproved = React.useMemo(() => scopeHooks.filter((hook) => !hook.approved), [scopeHooks]);
  const writable = hooksData?.approvals.status === 'ok' && scopeState?.status === 'ok';
  const scopeName = t(activeScope === 'project' ? 'settings.hooks.scope.project' : 'settings.hooks.scope.user');
  const scopeLabel = activeScope === 'project' && hooksData?.project
    ? <>{scopeName} · <bdi dir="ltr">{hooksData.project.path}</bdi></>
    : scopeName;
  const approvals = approveTarget === 'all' ? unapproved : approveTarget ? [approveTarget] : [];
  const approveLabel = t(approveTarget === 'all' ? 'settings.hooks.actions.approveAll' : 'settings.hooks.actions.approve');
  const eventInfoByEvent = React.useMemo(
    () => new Map((hooksData?.events ?? []).map((entry) => [entry.event, entry] as const)),
    [hooksData?.events],
  );
  const groups = React.useMemo(() => {
    const grouped = new Map<string, { key: string; label: string; hooks: HookView[] }>();
    for (const hook of scopeHooks) {
      const packageName = hookPackageName(hook);
      const key = packageName ? `package:${packageName.toLowerCase()}` : 'custom';
      const existing = grouped.get(key);
      if (existing) {
        existing.hooks.push(hook);
      } else {
        grouped.set(key, {
          key,
          label: packageName ?? t('settings.hooks.group.custom'),
          hooks: [hook],
        });
      }
    }
    return [...grouped.values()];
  }, [scopeHooks, t]);

  const openEditor = (hook: HookView | null) => {
    if (!busy && writable) setEditor({ hook, revision: scopeState.revision });
  };

  const handleToggle = React.useCallback(async (hook: HookView, enabled: boolean) => {
    await save({
      scope: activeScope,
      hooks: scopeHooks.map((entry) => (entry.id === hook.id ? { ...entry, enabled } : entry)),
      approveIds: [hook.id],
    });
  }, [activeScope, save, scopeHooks]);

  const handleEditorSubmit = React.useCallback(async (definition: HookDefinition): Promise<boolean> => {
    if (!writable || editor?.revision !== scopeState.revision) return false;
    const next = editor.hook
      ? scopeHooks.map((entry) => (entry.id === definition.id ? definition : entry))
      : [...scopeHooks, definition];
    return save({ scope: activeScope, hooks: next, approveIds: [definition.id] });
  }, [activeScope, editor, save, scopeHooks, scopeState, writable]);

  const handleDelete = () => {
    if (!deleteTarget || busy) return;
    setDeleteTarget(null);
    void save({ scope: activeScope, hooks: scopeHooks.filter((entry) => entry.id !== deleteTarget.id) });
  };

  const handleApprove = () => {
    if (approvals.length === 0 || busy) return;
    setApproveTarget(null);
    void save({ scope: activeScope, hooks: scopeHooks, approveIds: approvals.map((entry) => entry.id) });
  };

  const renderAlert = (message: string, onRetry?: () => void) => (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--status-error-background)] px-4 py-3">
      <p className="min-w-0 flex-1 basis-64 typography-meta text-[var(--status-error)]" dir="auto">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('settings.hooks.actions.retry')}
        </Button>
      ) : null}
    </div>
  );

  const renderHookRow = (hook: HookView) => {
    const info = eventInfoByEvent.get(hook.event);
    const actions = writable ? [
      ...(!hook.approved
        ? [{ label: t('settings.hooks.actions.approve'), icon: 'shield-check' as const, onSelect: () => setApproveTarget(hook) }]
        : []),
      { label: t('settings.hooks.actions.edit'), icon: 'edit' as const, onSelect: () => openEditor(hook) },
      {
        label: t('settings.common.actions.delete'),
        icon: 'delete-bin' as const,
        destructive: true,
        onSelect: () => setDeleteTarget(hook),
      },
    ] : [];
    const details = (
      <>
        <span className={cn('oc-tile-inset flex size-8 shrink-0 items-center justify-center rounded-lg', !hook.enabled && 'opacity-60')}>
          <Icon name="terminal-box" className="size-4 text-muted-foreground" />
        </span>
        <div className={cn('min-w-0 flex-1', !hook.enabled && 'opacity-60')}>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate typography-ui-label font-medium text-foreground" title={hook.name}>{hook.name}</span>
            <SettingsCardChip>{hook.event}</SettingsCardChip>
            {!hook.approved ? <SettingsCardPill tone="warning">{t('settings.hooks.list.needsApproval')}</SettingsCardPill> : null}
            {!hook.enabled ? <SettingsCardPill tone="neutral">{t('settings.hooks.list.disabled')}</SettingsCardPill> : null}
            {info?.experimental ? <SettingsCardChip>{t('settings.hooks.badge.experimental')}</SettingsCardChip> : null}
            {info && !info.blocking ? <SettingsCardChip>{t('settings.hooks.badge.observeOnly')}</SettingsCardChip> : null}
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 typography-micro text-muted-foreground">
            {hook.matcher ? (
              <span className="max-w-full truncate font-mono" title={hook.matcher}>
                {t('settings.hooks.editor.matcher')}: {hook.matcher}
              </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate font-mono" title={hook.command}>{hook.command}</span>
          </div>
        </div>
      </>
    );

    return (
      <li key={hook.id} data-hook-id={hook.id} className="transition-colors hover:bg-[var(--interactive-hover)]/30">
        <div className="flex min-w-0 items-center gap-2 px-4 py-3">
          {writable ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => openEditor(hook)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] disabled:opacity-60"
            >
              {details}
            </button>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-3">{details}</div>
          )}
          <div className="flex shrink-0 items-center gap-1">
            {actions.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    className="h-8 w-8 text-muted-foreground"
                    aria-label={t('settings.hooks.actions.more', { name: hook.name })}
                    title={t('settings.hooks.actions.more', { name: hook.name })}
                  >
                    <Icon name="more" className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-fit min-w-32">
                  {actions.map((action) => (
                    <DropdownMenuItem
                      key={action.label}
                      disabled={busy}
                      variant={action.destructive ? 'destructive' : 'default'}
                      onClick={action.onSelect}
                    >
                      <Icon name={action.icon} className="size-4" />
                      {action.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Switch
              checked={hook.enabled}
              disabled={!writable || busy}
              onCheckedChange={(checked) => { void handleToggle(hook, checked); }}
              aria-label={`${hook.name}: ${t('settings.hooks.editor.enabled')}`}
            />
          </div>
        </div>
      </li>
    );
  };

  const renderScopeContent = () => {
    if (load.status === 'loading') {
      return <p className={SETTINGS_HELPER_CLASS}>{t('common.loading')}</p>;
    }
    if (load.status === 'failed') {
      return renderAlert(t('settings.hooks.error.loadFailed', { reason: load.reason }), () => { void reload(); });
    }
    if (!hooksData) return null;

    if (hooksData.approvals.status === 'invalid') {
      return renderAlert(t('settings.hooks.error.approvalsInvalid', { reason: hooksData.approvals.reason }));
    }
    if (activeScope === 'project' && !hooksData.project) {
      return renderAlert(t('settings.hooks.error.loadFailed', { reason: t('settings.hooks.scope.noProject') }), () => { void reload(); });
    }
    if (scopeState?.status === 'invalid') {
      return renderAlert(t('settings.hooks.error.scopeInvalid', { reason: scopeState.reason }), () => { void reload(); });
    }
    if (!scopeState) return null;

    return (
      <div className="space-y-4">
        {unapproved.length > 0 ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--status-warning-background)] px-4 py-3">
            <p className="min-w-0 flex-1 basis-64 typography-meta text-[var(--status-warning)]" dir="auto">
              {t('settings.hooks.list.approvalNotice')}
            </p>
            {writable ? (
              <Button variant="outline" size="sm" onClick={() => setApproveTarget('all')} disabled={busy}>
                {t('settings.hooks.actions.approveAll')}
              </Button>
            ) : null}
          </div>
        ) : null}

        {groups.length > 0 ? (
          <div className="space-y-3">
            {groups.map((group) => (
              <section key={group.key} data-hook-group={group.key} className="oc-tile overflow-hidden rounded-xl">
                <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-subtle)] px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon name="terminal-box" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate typography-ui-label font-medium text-foreground" title={group.label}>{group.label}</span>
                  </div>
                  <span className="shrink-0 typography-micro text-muted-foreground">
                    {t('settings.hooks.group.count', { count: group.hooks.length })}
                  </span>
                </div>
                <ul className="divide-y divide-[var(--surface-subtle)]">
                  {group.hooks.map(renderHookRow)}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className={SETTINGS_HELPER_CLASS}>{t('settings.hooks.list.empty')}</p>
        )}
      </div>
    );
  };

  return (
    <SettingsPageLayout
      title={t('settings.page.hooks.title')}
      description={t('settings.hooks.page.description')}
    >
      <SettingsSection
        title={t('settings.hooks.scope.title')}
        description={t('settings.hooks.scope.description')}
        settingsItem="hooks.scope"
        contentClassName="space-y-1"
      >
        <SettingsFieldRow
          label={t('settings.hooks.scope.projectLabel')}
          info={t('settings.hooks.scope.projectInfo')}
          description={canSelectProject ? undefined : t('settings.hooks.scope.noProject')}
        >
          {canSelectProject ? <SettingsProjectSelector /> : null}
        </SettingsFieldRow>
        <SettingsFieldRow label={t('settings.hooks.scope.scopeLabel')}>
          <SettingsChipGroup<HookScope>
            aria-label={t('settings.hooks.scope.scopeLabel')}
            value={activeScope}
            onChange={setScope}
            options={[
              { value: 'global', label: t('settings.hooks.scope.user') },
              {
                value: 'project',
                label: t('settings.hooks.scope.project'),
                disabled: !projectId,
              },
            ]}
          />
        </SettingsFieldRow>
        {activeScope === 'project' && hooksData?.project ? (
          <p className={SETTINGS_HELPER_CLASS} dir="ltr">
            {t('settings.hooks.scope.projectFile', { path: `${hooksData.project.path}/${hooksData.project.file}` })}
          </p>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title={t('settings.hooks.list.title')}
        description={t('settings.hooks.notice.experimental')}
        settingsItem="hooks.list"
        headerAction={writable ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => openEditor(null)}
            data-settings-item="hooks.create"
          >
            <Icon name="add" className="size-4" />
            {t('settings.hooks.actions.add')}
          </Button>
        ) : null}
      >
        {renderScopeContent()}
      </SettingsSection>

      {editor ? (
        <HookEditorDialog
          hook={editor.hook}
          scopeLabel={scopeLabel}
          saveBlocked={!writable
            ? renderScopeContent()
            : editor.revision !== scopeState.revision
              ? renderAlert(t('settings.hooks.error.staleDraft', { scope: scopeName }))
              : null}
          events={hooksData?.events ?? []}
          saving={busy}
          onOpenChange={(open) => {
            if (!open) setEditor(null);
          }}
          onSubmit={handleEditorSubmit}
        />
      ) : null}

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open && !busy) setDeleteTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('settings.hooks.deleteDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('settings.hooks.deleteDialog.description', { name: deleteTarget?.name ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)} disabled={busy}>
              {t('settings.common.actions.cancel')}
            </Button>
            <Button variant="destructive" size="sm" onClick={handleDelete} disabled={busy}>
              {t('settings.common.actions.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={approvals.length > 0} onOpenChange={(open) => { if (!open && !busy) setApproveTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{approveLabel}</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {approvals.length === 1
                ? t('settings.hooks.approveDialog.description', { name: approvals[0].name, event: approvals[0].event })
                : t('settings.hooks.approveAllDialog.description', { count: approvals.length })}
            </DialogDescription>
          </DialogHeader>
          <div className="shrink-0 space-y-3 [overflow-wrap:anywhere]">
            <p className="typography-ui-label">{scopeLabel}</p>
            {approvals.map((hook) => (
              <div key={hook.id} className="space-y-1">
                {approvals.length > 1 ? (
                  <p className="typography-meta"><bdi>{hook.name}</bdi> · <bdi>{hook.event}</bdi></p>
                ) : null}
                <pre dir="ltr" className="whitespace-pre-wrap font-mono typography-meta select-text">{hook.command}</pre>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setApproveTarget(null)} disabled={busy}>
              {t('settings.common.actions.cancel')}
            </Button>
            <Button size="sm" onClick={handleApprove} disabled={busy}>{approveLabel}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsPageLayout>
  );
};
