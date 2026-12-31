import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { selectMcpServersForDirectory, useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { useMcpStore } from '@/stores/useMcpStore';
import {
  useAgentsStore,
  type PermissionEffect,
  type PermissionRule,
  type AgentWithExtras,
} from '@/stores/useAgentsStore';
import {
  SettingsSection,
  SettingsChipGroup,
  SETTINGS_FIELD_LABEL_CLASS,
  SETTINGS_HELPER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import {
  AUTOSAVE_SAVED,
  AUTOSAVE_UNCHANGED,
  autosaveFailed,
  type AutosaveResult,
} from '@/components/sections/shared/SettingsAutosave';
import {
  BUILTIN_ACTIONS,
  EFFECTS,
  OPENCHAMBER_ACTIONS,
  cloneModel,
  effectiveEffect,
  emptyModel,
  modelsEqual,
  parseRules,
  serializeRules,
  type KeyState,
  type PermissionModel,
} from './agentPermissionModel';
import type { WriteAgent } from './useAgentOverride';


const KEY_WORDS = new Map([['opencode', 'OpenCode'], ['openchamber', 'OpenChamber'], ['api', 'API']]);

const formatKeyLabel = (key: string): string =>
  key
    .split(/[_-]/)
    .filter(Boolean)
    .map((part) => KEY_WORDS.get(part) ?? part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const PATTERN_HINT_ACTIONS: ReadonlySet<string> = new Set([
  'shell',
  'edit',
  'read',
  'glob',
  'grep',
  'patch',
  'webfetch',
  'skill',
  'subagent',
  'external_directory',
  'opencode_api',
]);

const EMPTY_KEY: KeyState = { effect: null, patterns: [] };

export interface PermissionsSaveHandle {
  save: () => Promise<AutosaveResult>;
  change: PermissionModel | null;
}

interface AgentPermissionsEditorProps {
  agent: AgentWithExtras;
  writeAgent: WriteAgent;
  registerSave: (handle: PermissionsSaveHandle, mounted: boolean) => void;
  takeKeptChange: () => PermissionModel | null;
  requestSave: () => void;
}

export const AgentPermissionsEditor: React.FC<AgentPermissionsEditorProps> = ({
  agent,
  writeAgent,
  registerSave,
  takeKeptChange,
  requestSave,
}) => {
  const { t } = useI18n();
  const fetchAgentPermissions = useAgentsStore((state) => state.fetchAgentPermissions);

  const [globalRules, setGlobalRules] = React.useState<PermissionRule[]>([]);
  const [baseline, setBaseline] = React.useState<PermissionModel>(emptyModel);
  const [model, setModel] = React.useState<PermissionModel>(emptyModel);
  const [readRevision, setReadRevision] = React.useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [expandedKeys, setExpandedKeys] = React.useState<Record<string, boolean>>({});
  const [customKeyDraft, setCustomKeyDraft] = React.useState('');
  const [reloadToken, setReloadToken] = React.useState(0);

  const agentName = agent.name;
  const settingsDirectory = useSettingsDirectory();

  const loadMcpConfigs = useMcpConfigStore((state) => state.loadMcpConfigs);
  const mcpServers = useMcpConfigStore((state) => selectMcpServersForDirectory(state, settingsDirectory));
  const mcpStatus = useMcpStore(
    React.useCallback((state) => state.getStatusForDirectory(settingsDirectory), [settingsDirectory]),
  );
  React.useEffect(() => {
    void loadMcpConfigs({ directory: settingsDirectory });
  }, [loadMcpConfigs, settingsDirectory]);

  React.useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadFailed(false);
    void (async () => {
      const envelope = await fetchAgentPermissions(agentName, settingsDirectory);
      if (cancelled) return;
      if (!envelope) {
        setLoadFailed(true);
        setIsLoading(false);
        return;
      }
      const parsed = parseRules(envelope.agent);
      const kept = takeKeptChange();
      setGlobalRules(envelope.global);
      setReadRevision(envelope.revision);
      setBaseline(cloneModel(parsed));
      setModel(kept ? cloneModel(kept) : parsed);
      setExpandedKeys({});
      setIsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [agentName, fetchAgentPermissions, reloadToken, settingsDirectory, takeKeptChange]);

  const save = React.useCallback(async (): Promise<AutosaveResult> => {
    if (modelsEqual(model, baseline)) return AUTOSAVE_UNCHANGED;
    const result = await writeAgent({ permissions: serializeRules(model) }, readRevision);
    if (result.conflict) setReloadToken((token) => token + 1);
    if (result.ok || result.written) setBaseline(cloneModel(model));
    if (!result.ok) {
      return autosaveFailed(t('settings.agents.page.permissionsEditor.toast.saveFailed'));
    }
    return AUTOSAVE_SAVED;
  }, [baseline, model, readRevision, t, writeAgent]);

  const saveHandle = React.useRef<PermissionsSaveHandle>({ save, change: null }).current;
  saveHandle.save = save;
  saveHandle.change = modelsEqual(model, baseline) ? null : model;
  React.useEffect(() => {
    registerSave(saveHandle, true);
    return () => registerSave(saveHandle, false);
  }, [registerSave, saveHandle]);

  const mcpKeys = React.useMemo(
    () => mcpServers.map((server) => ({ key: `${server.name}_*`, server: server.name })),
    [mcpServers],
  );
  const toolKeys = React.useMemo(() => {
    const keys: string[] = [...BUILTIN_ACTIONS, ...OPENCHAMBER_ACTIONS];
    const mcp = new Set(mcpKeys.map((entry) => entry.key));
    for (const key of Object.keys(model.keys)) {
      if (!keys.includes(key) && !mcp.has(key)) keys.push(key);
    }
    return keys;
  }, [mcpKeys, model.keys]);

  const mcpStatusLabel = (server: string): string | null => {
    const status = mcpStatus?.[server]?.status.status;
    switch (status) {
      case 'connected':
        return t('settings.mcp.page.status.label.connected');
      case 'failed':
        return t('settings.mcp.page.status.label.failed');
      case 'needs_auth':
        return t('settings.mcp.page.status.label.needsAuth');
      case 'disabled':
        return t('settings.agents.page.permissionsEditor.mcpStatus.disabled');
      case 'pending':
        return t('settings.agents.page.permissionsEditor.mcpStatus.pending');
      default:
        return null;
    }
  };

  const effectiveFor = React.useCallback(
    (key: string): PermissionEffect => effectiveEffect(key, { global: globalRules, agentGlobal: model.global }),
    [globalRules, model.global],
  );

  const setGlobal = (effect: PermissionEffect | null) => {
    setModel((current) => ({ ...current, global: effect }));
    requestSave();
  };

  const setKeyEffect = (key: string, effect: PermissionEffect | null) => {
    setModel((current) => {
      const next = cloneModel(current);
      const state = next.keys[key] ?? { effect: null, patterns: [] };
      state.effect = effect;
      if (state.effect === null && state.patterns.length === 0) delete next.keys[key];
      else next.keys[key] = state;
      return next;
    });
    requestSave();
  };

  const setPattern = (key: string, index: number, pattern: string, effect: PermissionEffect, saveNow: boolean) => {
    setModel((current) => {
      const next = cloneModel(current);
      const state = next.keys[key] ?? { effect: null, patterns: [] };
      state.patterns[index] = { pattern, effect };
      next.keys[key] = state;
      return next;
    });
    if (saveNow) requestSave();
  };

  const addPattern = (key: string) => {
    setModel((current) => {
      const next = cloneModel(current);
      const state = next.keys[key] ?? { effect: null, patterns: [] };
      state.patterns.push({ pattern: '', effect: 'allow' });
      next.keys[key] = state;
      return next;
    });
    setExpandedKeys((current) => ({ ...current, [key]: true }));
  };

  const removePattern = (key: string, index: number) => {
    setModel((current) => {
      const next = cloneModel(current);
      const state = next.keys[key];
      if (!state) return current;
      state.patterns.splice(index, 1);
      if (state.effect === null && state.patterns.length === 0) delete next.keys[key];
      return next;
    });
    requestSave();
  };

  const addCustomKey = () => {
    const key = customKeyDraft.trim();
    if (!key || key === '*') return;
    setModel((current) => {
      if (current.keys[key]) return current;
      const next = cloneModel(current);
      next.keys[key] = { effect: 'ask', patterns: [] };
      return next;
    });
    setCustomKeyDraft('');
    requestSave();
  };

  const effectLabel = (effect: PermissionEffect): string => t(
    effect === 'allow'
      ? 'settings.agents.page.permissionsEditor.action.allow'
      : effect === 'ask'
        ? 'settings.agents.page.permissionsEditor.action.ask'
        : 'settings.agents.page.permissionsEditor.action.deny',
  );

  const inheritLabel = t('settings.agents.page.permissionsEditor.action.inherit');
  const defaultChipLabel = t('settings.agents.page.permissionsEditor.action.default');

  const chipOptions = (unsetLabel?: string) => [
    ...(unsetLabel ? [{ value: 'inherit', label: unsetLabel }] : []),
    ...EFFECTS.map((effect) => ({ value: effect, label: effectLabel(effect) })),
  ];

  const renderEffectChips = (
    value: PermissionEffect | null,
    onChange: (effect: PermissionEffect | null) => void,
    ariaLabel: string,
    unsetLabel: string = inheritLabel,
  ) => (
    <SettingsChipGroup
      value={value ?? 'inherit'}
      options={chipOptions(unsetLabel)}
      // SAFETY: the chip group only emits the values it was given: `inherit`
      // or one of the three permission effects.
      onChange={(next) => onChange(next === 'inherit' ? null : (next as PermissionEffect))}
      aria-label={ariaLabel}
    />
  );

  if (isLoading) {
    return (
      <SettingsSection title={t('settings.agents.page.section.toolPermissions')}>
        <p className={SETTINGS_HELPER_CLASS}>{t('common.loading')}</p>
      </SettingsSection>
    );
  }

  if (loadFailed) {
    return (
      <SettingsSection title={t('settings.agents.page.section.toolPermissions')}>
        <div className="flex items-center gap-3">
          <p className="typography-meta text-[var(--status-error)]">
            {t('settings.agents.page.permissionsEditor.state.loadFailed')}
          </p>
          <Button variant="outline" size="sm" onClick={() => setReloadToken((token) => token + 1)}>
            {t('settings.agents.page.permissionsEditor.actions.retry')}
          </Button>
        </div>
      </SettingsSection>
    );
  }

  const renderRow = (key: string, label: string, statusLabel: string | null): React.ReactNode => {
    const state = model.keys[key] ?? EMPTY_KEY;
    const supportsPatterns = PATTERN_HINT_ACTIONS.has(key) || state.patterns.length > 0;
    const isExpanded = expandedKeys[key] === true;

    return (
      <div key={key} className="border-t border-edge-muted py-2">
        <div className="flex flex-col gap-2 @xl:flex-row @xl:items-center @xl:justify-between">
          <button
            type="button"
            onClick={supportsPatterns ? () => setExpandedKeys((current) => ({ ...current, [key]: !isExpanded })) : undefined}
            className={cn('oc-control-focus flex min-w-0 items-center gap-1.5 rounded text-start outline-none', !supportsPatterns && 'cursor-default')}
            aria-expanded={supportsPatterns ? isExpanded : undefined}
          >
            <Icon
              name="arrow-down-s"
              className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', !isExpanded && '-rotate-90 rtl:rotate-90', !supportsPatterns && 'opacity-0')}
            />
            <span className={SETTINGS_FIELD_LABEL_CLASS}>{label}</span>
            <span className="typography-micro font-mono text-muted-foreground">{key}</span>
            {statusLabel && (
              <span className="typography-micro rounded bg-muted px-1 text-muted-foreground">{statusLabel}</span>
            )}
            {state.effect === null && (
              <span className="typography-micro text-muted-foreground">
                {t('settings.agents.page.permissionsEditor.effectiveHint', { action: effectLabel(effectiveFor(key)) })}
              </span>
            )}
            {state.patterns.length > 0 && (
              <span className="typography-micro rounded bg-muted px-1 text-muted-foreground">
                {t('settings.agents.page.permissionsEditor.ruleCount', { count: String(state.patterns.length) })}
              </span>
            )}
          </button>
          {renderEffectChips(
            state.effect,
            (effect) => setKeyEffect(key, effect),
            t('settings.agents.page.permissionsEditor.keyAria', { key }),
          )}
        </div>

        {isExpanded && supportsPatterns && (
          <div className="mt-2 space-y-2 ps-5">
            {state.patterns.map((rule, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <Input
                  value={rule.pattern}
                  onChange={(event) => setPattern(key, index, event.target.value, rule.effect, false)}
                  placeholder={t('settings.agents.page.permissionsEditor.patternPlaceholder')}
                  aria-label={t('settings.agents.page.permissionsEditor.patternActionAria', { key })}
                  className="w-full max-w-[24rem] min-w-0 flex-1 font-mono text-xs"
                />
                <SettingsChipGroup
                  value={rule.effect}
                  options={chipOptions()}
                  // SAFETY: the chip group only emits the values it was
                  // given, and those are exactly the three effects.
                  onChange={(next) => setPattern(key, index, rule.pattern, next as PermissionEffect, true)}
                  aria-label={t('settings.agents.page.permissionsEditor.patternActionAria', { key })}
                />
                <Button
                  variant="destructive"
                  size="icon"
                  className="size-7 shrink-0"
                  onClick={() => removePattern(key, index)}
                  aria-label={t('settings.agents.page.permissionsEditor.actions.removeRuleAria')}
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => addPattern(key)}>
              <Icon name="add" className="me-1 h-3.5 w-3.5" />
              {t('settings.agents.page.permissionsEditor.actions.addRule')}
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <SettingsSection
      title={t('settings.agents.page.section.toolPermissions')}
      settingsItem="agents.permissions"
      info={t('settings.agents.page.permissionsEditor.sectionInfo')}
      contentClassName="space-y-4"
    >
      <div className="flex flex-col gap-2 pb-2 @xl:flex-row @xl:items-center @xl:justify-between">
        <div className="flex items-center gap-1.5">
          <span className={SETTINGS_FIELD_LABEL_CLASS}>
            {t('settings.agents.page.permissionsEditor.defaultLabel')}
          </span>
          <SettingsInfoHint>{t('settings.agents.page.permissionsEditor.defaultInfo')}</SettingsInfoHint>
          {model.global === null && (
            <span className="typography-micro text-muted-foreground">
              {t('settings.agents.page.permissionsEditor.effectiveHint', { action: effectLabel(effectiveFor('*')) })}
            </span>
          )}
        </div>
        {renderEffectChips(model.global, setGlobal, t('settings.agents.page.permissionsEditor.defaultAria'), defaultChipLabel)}
      </div>

      <div>
        {toolKeys.map((key) => renderRow(key, formatKeyLabel(key), null))}
      </div>

      {mcpKeys.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5 border-t border-edge-muted pt-3 pb-1">
            <span className={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.agents.page.permissionsEditor.mcpTitle')}</span>
            <SettingsInfoHint>{t('settings.agents.page.permissionsEditor.mcpInfo')}</SettingsInfoHint>
          </div>
          {mcpKeys.map((entry) => renderRow(entry.key, entry.server, mcpStatusLabel(entry.server)))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-edge-muted pt-3">
        <Input
          value={customKeyDraft}
          onChange={(event) => setCustomKeyDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              addCustomKey();
            }
          }}
          placeholder={t('settings.agents.page.permissionsEditor.customKeyPlaceholder')}
          className="w-full max-w-[16rem] font-mono text-xs"
        />
        <Button variant="outline" size="sm" onClick={addCustomKey} disabled={!customKeyDraft.trim()}>
          <Icon name="add" className="me-1 h-3.5 w-3.5" />
          {t('settings.agents.page.permissionsEditor.actions.addKey')}
        </Button>
      </div>
    </SettingsSection>
  );
};
