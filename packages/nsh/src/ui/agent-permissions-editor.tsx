import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { Accessor } from "nsh";

import type { McpServerStatus } from "@/lib/opencode/model";
import type { AgentWithExtras, PermissionEffect, PermissionRule } from "@/stores/useAgentsStore";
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
} from "@/components/sections/agents/agentPermissionModel";
import { t } from "../lib/i18n";
import { AUTOSAVE_SAVED, AUTOSAVE_UNCHANGED, autosaveFailed, type AutosaveResult } from "../ported/components/sections/shared/SettingsAutosave";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { SettingsChipGroup, SettingsSection, SETTINGS_FIELD_LABEL_CLASS, SETTINGS_HELPER_CLASS } from "./settings-section";
import { SettingsInfoHint } from "./settings-info-hint";

export type AgentPermissionsEnvelope = {
  global: PermissionRule[];
  agent: PermissionRule[];
};

export type AgentPermissionsMcpServer = {
  name: string;
};

export interface PermissionsSaveHandle {
  save: () => Promise<AutosaveResult>;
  change: PermissionModel | null;
}

export type AgentPermissionsEditorProps = {
  agent: AgentWithExtras;
  registerSave: (handle: PermissionsSaveHandle, mounted: boolean) => void;
  takeKeptChange: () => PermissionModel | null;
  requestSave: () => void;
  settingsDirectory?: string | null;
  fetchAgentPermissions?: (name: string, directory?: string | null) => Promise<AgentPermissionsEnvelope | null>;
  updateAgent?: (name: string, config: { permissions: PermissionRule[] }, directory?: string | null) => Promise<{ ok: boolean }>;
  loadMcpConfigs?: (options: { directory?: string | null }) => Promise<boolean>;
  mcpServers?: readonly AgentPermissionsMcpServer[];
  mcpStatus?: Readonly<Partial<Record<string, McpServerStatus>>>;
  testID?: string;
};

const EMPTY_ENVELOPE: AgentPermissionsEnvelope = { global: [], agent: [] };

const formatKeyLabel = (key: string): string =>
  key
    .split(/[_-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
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
]);

const EMPTY_KEY: KeyState = { effect: null, patterns: [] };

const META_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO_CLASS = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const effectLabel = (effect: PermissionEffect): string =>
  effect === 'allow'
    ? t('settings.agents.page.permissionsEditor.action.allow')
    : effect === 'ask'
      ? t('settings.agents.page.permissionsEditor.action.ask')
      : t('settings.agents.page.permissionsEditor.action.deny');

const mcpStatusLabel = (status: string | undefined): string | null => {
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

type ChipValue = PermissionEffect | 'inherit';

const chipOptions = (unsetLabel?: string): Array<{ value: ChipValue; label: string }> => [
  ...(unsetLabel ? [{ value: 'inherit' as const, label: unsetLabel }] : []),
  ...EFFECTS.map((effect) => ({ value: effect, label: effectLabel(effect) })),
];

const effectOfChip = (value: ChipValue): PermissionEffect | null => (value === 'inherit' ? null : value);

const patternEffectOfChip = (value: ChipValue, fallback: PermissionEffect): PermissionEffect =>
  value === 'inherit' ? fallback : value;

function RowText(props: { text: string; class: string; testID?: string }) {
  const floor = signal<number | undefined>(undefined);
  const words = () => props.text.split(/\s+|(?<=-)/).filter(Boolean);
  return (
    <>
      <Text testID={props.testID} class={cx(words().length > 1 ? "shrink" : "shrink-0", props.class)} style={{ minWidth: floor() }}>
        {props.text}
      </Text>
      <If when={words().length > 1}>
        <Text
          class={cx("pointer-events-none absolute start-0 top-0 h-0 whitespace-pre opacity-0", props.class)}
          accessibilityElementsHidden
          onLayout={({ bounds }) => floor.set(Math.ceil(bounds.size.width))}
        >
          {words().join("\n")}
        </Text>
      </If>
    </>
  );
}

export function AgentPermissionsEditor(props: AgentPermissionsEditorProps) {
  const globalRules = signal<PermissionRule[]>([]);
  const baseline = signal<PermissionModel>(emptyModel());
  const model = signal<PermissionModel>(emptyModel());
  const isLoading = signal(true);
  const loadFailed = signal(false);
  const expandedKeys = signal<ReadonlySet<string>>(new Set());
  const customKeyDraft = signal('');
  const reloadToken = signal(0);

  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const { agentName, directory } = untracked(() => ({ agentName: props.agent.name, directory: props.settingsDirectory ?? null }));

  effect(() => {
    const load = props.loadMcpConfigs;
    if (load) untracked(() => void load({ directory }));
  });

  effect(() => {
    reloadToken();
    let cancelled = false;
    untracked(() => {
      isLoading.set(true);
      loadFailed.set(false);
      const fetchPermissions = props.fetchAgentPermissions;
      void (async () => {
        const envelope = fetchPermissions ? await fetchPermissions(agentName, directory) : EMPTY_ENVELOPE;
        if (cancelled) return;
        if (!envelope) {
          loadFailed.set(true);
          isLoading.set(false);
          return;
        }
        const parsed = parseRules(envelope.agent);
        const kept = props.takeKeptChange();
        globalRules.set(envelope.global);
        baseline.set(cloneModel(parsed));
        model.set(kept ? cloneModel(kept) : parsed);
        expandedKeys.set(new Set());
        isLoading.set(false);
      })();
    });
    return () => {
      cancelled = true;
    };
  });

  const save = async (): Promise<AutosaveResult> => {
    const current = model();
    if (modelsEqual(current, baseline())) return AUTOSAVE_UNCHANGED;
    const update = props.updateAgent;
    const result = update
      ? await update(agentName, { permissions: serializeRules(current) }, directory)
      : { ok: false };
    if (!result.ok) {
      return autosaveFailed(t('settings.agents.page.permissionsEditor.toast.saveFailed'));
    }
    baseline.set(cloneModel(current));
    return AUTOSAVE_SAVED;
  };

  const saveHandle: PermissionsSaveHandle = {
    save,
    get change() {
      return untracked(() => (modelsEqual(model(), baseline()) ? null : model()));
    },
  };
  props.registerSave(saveHandle, true);
  cleanup(() => props.registerSave(saveHandle, false));

  const mcpKeys = computed(() => (props.mcpServers ?? []).map((server) => ({ key: `${server.name}_*`, server: server.name })));

  const toolKeys = computed(() => {
    const keys: string[] = [...BUILTIN_ACTIONS, ...OPENCHAMBER_ACTIONS];
    const mcp = new Set(mcpKeys().map((entry) => entry.key));
    for (const key of Object.keys(model().keys)) {
      if (!keys.includes(key) && !mcp.has(key)) keys.push(key);
    }
    return keys;
  });

  const effectiveFor = (key: string): PermissionEffect =>
    effectiveEffect(key, { global: globalRules(), agentGlobal: model().global });

  const setGlobal = (effect: PermissionEffect | null) => {
    model.set({ ...model(), global: effect });
    props.requestSave();
  };

  const setKeyEffect = (key: string, effect: PermissionEffect | null) => {
    const next = cloneModel(model());
    const state = next.keys[key] ?? { effect: null, patterns: [] };
    state.effect = effect;
    if (state.effect === null && state.patterns.length === 0) delete next.keys[key];
    else next.keys[key] = state;
    model.set(next);
    props.requestSave();
  };

  const setPattern = (key: string, index: number, pattern: string, effect: PermissionEffect, saveNow: boolean) => {
    const next = cloneModel(model());
    const state = next.keys[key] ?? { effect: null, patterns: [] };
    state.patterns[index] = { pattern, effect };
    next.keys[key] = state;
    model.set(next);
    if (saveNow) props.requestSave();
  };

  const setExpanded = (key: string, expanded: boolean) => {
    const next = new Set(expandedKeys());
    if (expanded) next.add(key);
    else next.delete(key);
    expandedKeys.set(next);
  };

  const addPattern = (key: string) => {
    const next = cloneModel(model());
    const state = next.keys[key] ?? { effect: null, patterns: [] };
    state.patterns.push({ pattern: '', effect: 'allow' });
    next.keys[key] = state;
    model.set(next);
    setExpanded(key, true);
  };

  const removePattern = (key: string, index: number) => {
    const current = model();
    if (current.keys[key]) {
      const next = cloneModel(current);
      const state = next.keys[key];
      state.patterns.splice(index, 1);
      if (state.effect === null && state.patterns.length === 0) delete next.keys[key];
      model.set(next);
    }
    props.requestSave();
  };

  const addCustomKey = () => {
    const key = customKeyDraft().trim();
    if (!key || key === '*') return;
    const current = model();
    if (!current.keys[key]) {
      const next = cloneModel(current);
      next.keys[key] = { effect: 'ask', patterns: [] };
      model.set(next);
    }
    customKeyDraft.set('');
    props.requestSave();
  };

  const sectionTitle = () => t('settings.agents.page.section.toolPermissions');

  const PermissionRow = (row: { actionKey: Accessor<string>; label: Accessor<string>; statusLabel: Accessor<string | null> }) => {
    const rowID = (part?: string) => id(part ? `row-${row.actionKey()}-${part}` : `row-${row.actionKey()}`);
    const state = () => model().keys[row.actionKey()] ?? EMPTY_KEY;
    const supportsPatterns = () => PATTERN_HINT_ACTIONS.has(row.actionKey()) || state().patterns.length > 0;
    const isExpanded = () => expandedKeys().has(row.actionKey());
    const shownExpanded = () => isExpanded() && supportsPatterns();

    return (
      <View testID={rowID()} class="border-t border-edge-muted py-2">
        <View class="flex flex-col gap-2 @xl:flex-row @xl:items-center @xl:justify-between">
          <View
            testID={rowID("toggle")}
            role="button"
            onPress={supportsPatterns() ? () => setExpanded(row.actionKey(), !isExpanded()) : undefined}
            class={cx("flex min-w-0 shrink items-center gap-1.5 text-start", !supportsPatterns() && "cursor-default")}
            accessibilityState={{ expanded: supportsPatterns() ? isExpanded() : undefined }}
          >
            <Icon
              name={shownExpanded() ? 'arrow-down-s' : 'arrow-right-s'}
              class={cx("h-3.5 w-3.5 shrink-0 text-muted-foreground", !supportsPatterns() && "opacity-0")}
            />
            <RowText testID={rowID("label")} text={row.label()} class={SETTINGS_FIELD_LABEL_CLASS} />
            <RowText testID={rowID("key")} text={row.actionKey()} class={`${MICRO_CLASS} font-mono text-muted-foreground`} />
            <If when={row.statusLabel()}>
              {(label) => (
                <RowText testID={rowID("status")} text={label()} class={`${MICRO_CLASS} rounded bg-muted px-1 text-muted-foreground`} />
              )}
            </If>
            <If when={state().effect === null}>
              <RowText
                testID={rowID("hint")}
                text={t('settings.agents.page.permissionsEditor.effectiveHint', { action: effectLabel(effectiveFor(row.actionKey())) })}
                class={`${MICRO_CLASS} text-muted-foreground`}
              />
            </If>
            <If when={state().patterns.length > 0}>
              <RowText
                testID={rowID("count")}
                text={t('settings.agents.page.permissionsEditor.ruleCount', { count: String(state().patterns.length) })}
                class={`${MICRO_CLASS} rounded bg-muted px-1 text-muted-foreground`}
              />
            </If>
          </View>
          <SettingsChipGroup
            testID={rowID("chips")}
            class="shrink"
            value={state().effect ?? 'inherit'}
            options={chipOptions(t('settings.agents.page.permissionsEditor.action.inherit'))}
            onChange={(next: ChipValue) => setKeyEffect(row.actionKey(), effectOfChip(next))}
            accessibilityLabel={t('settings.agents.page.permissionsEditor.keyAria', { key: row.actionKey() })}
          />
        </View>

        <If when={shownExpanded()}>
          <View testID={rowID("patterns")} class="mt-2 gap-2 ps-5">
            <Each of={state().patterns} key="index">
              {(rule, index) => (
                <View testID={rowID(`pattern-${index()}`)} class="flex flex-wrap items-center gap-2">
                  <Input
                    testID={rowID(`pattern-${index()}-input`)}
                    value={rule().pattern}
                    onChange={(nextValue) => setPattern(row.actionKey(), index(), nextValue, rule().effect, false)}
                    onBlur={props.requestSave}
                    placeholder={t('settings.agents.page.permissionsEditor.patternPlaceholder')}
                    label={t('settings.agents.page.permissionsEditor.patternActionAria', { key: row.actionKey() })}
                    class="h-8 w-full max-w-[24rem] min-w-0 flex-1 font-mono text-xs"
                  />
                  <SettingsChipGroup
                    testID={rowID(`pattern-${index()}-chips`)}
                    value={rule().effect}
                    options={chipOptions()}
                    onChange={(next: ChipValue) =>
                      setPattern(row.actionKey(), index(), rule().pattern, patternEffectOfChip(next, rule().effect), true)}
                    accessibilityLabel={t('settings.agents.page.permissionsEditor.patternActionAria', { key: row.actionKey() })}
                  />
                  <Button
                    testID={rowID(`pattern-${index()}-remove`)}
                    variant="ghost"
                    size="icon"
                    class="h-7 w-7 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onPress={() => removePattern(row.actionKey(), index())}
                    accessibilityLabel={t('settings.agents.page.permissionsEditor.actions.removeRuleAria')}
                  >
                    <Icon name="close" class="size-4" />
                  </Button>
                </View>
              )}
            </Each>
            <Button testID={rowID("add-rule")} variant="outline" size="xs" class="self-start font-normal" onPress={() => addPattern(row.actionKey())}>
              <Icon name="add" class="me-1 size-4" />
              <Text>{t('settings.agents.page.permissionsEditor.actions.addRule')}</Text>
            </Button>
          </View>
        </If>
      </View>
    );
  };

  return () => {
    if (isLoading()) {
      return (
        <SettingsSection testID={props.testID} title={sectionTitle()}>
          <Text testID={id("loading")} class={SETTINGS_HELPER_CLASS}>{t('common.loading')}</Text>
        </SettingsSection>
      );
    }

    if (loadFailed()) {
      return (
        <SettingsSection testID={props.testID} title={sectionTitle()}>
          <View testID={id("load-failed")} class="flex items-center gap-3">
            <Text testID={id("load-failed-text")} class={`${META_CLASS} text-status-error`}>
              {t('settings.agents.page.permissionsEditor.state.loadFailed')}
            </Text>
            <Button
              testID={id("retry")}
              variant="outline"
              size="xs"
              onPress={() => reloadToken.set(reloadToken() + 1)}
              label={t('settings.agents.page.permissionsEditor.actions.retry')}
            />
          </View>
        </SettingsSection>
      );
    }

    return (
      <SettingsSection
        testID={props.testID}
        title={sectionTitle()}
        settingsItem="agents.permissions"
        info={t('settings.agents.page.permissionsEditor.sectionInfo')}
        contentClass="gap-4"
      >
        <View testID={id("default")} class="flex flex-col gap-2 pb-2 @xl:flex-row @xl:items-center @xl:justify-between">
          <View class="flex items-center gap-1.5">
            <Text testID={id("default-label")} class={SETTINGS_FIELD_LABEL_CLASS}>
              {t('settings.agents.page.permissionsEditor.defaultLabel')}
            </Text>
            <SettingsInfoHint testID={id("default-info")}>{t('settings.agents.page.permissionsEditor.defaultInfo')}</SettingsInfoHint>
            <If when={model().global === null}>
              <Text testID={id("default-hint")} class={`${MICRO_CLASS} text-muted-foreground`}>
                {t('settings.agents.page.permissionsEditor.effectiveHint', { action: effectLabel(effectiveFor('*')) })}
              </Text>
            </If>
          </View>
          <SettingsChipGroup
            testID={id("default-chips")}
            value={model().global ?? 'inherit'}
            options={chipOptions(t('settings.agents.page.permissionsEditor.action.default'))}
            onChange={(next: ChipValue) => setGlobal(effectOfChip(next))}
            accessibilityLabel={t('settings.agents.page.permissionsEditor.defaultAria')}
          />
        </View>

        <View testID={id("tools")}>
          <Each of={toolKeys()}>
            {(key) => <PermissionRow actionKey={key} label={() => formatKeyLabel(key())} statusLabel={() => null} />}
          </Each>
        </View>

        <If when={mcpKeys().length > 0}>
          <View testID={id("mcp")}>
            <View class="flex items-center gap-1.5 border-t border-edge-muted pt-3 pb-1">
              <Text testID={id("mcp-title")} class={SETTINGS_FIELD_LABEL_CLASS}>{t('settings.agents.page.permissionsEditor.mcpTitle')}</Text>
              <SettingsInfoHint testID={id("mcp-info")}>{t('settings.agents.page.permissionsEditor.mcpInfo')}</SettingsInfoHint>
            </View>
            <Each of={mcpKeys()} key={(entry) => entry.key}>
              {(entry) => (
                <PermissionRow
                  actionKey={() => entry().key}
                  label={() => entry().server}
                  statusLabel={() => mcpStatusLabel(props.mcpStatus?.[entry().server]?.status.status)}
                />
              )}
            </Each>
          </View>
        </If>

        <View testID={id("custom")} class="flex flex-wrap items-center gap-2 border-t border-edge-muted pt-3">
          <Input
            testID={id("custom-input")}
            value={customKeyDraft()}
            onChange={(value) => customKeyDraft.set(value)}
            onSubmit={() => addCustomKey()}
            placeholder={t('settings.agents.page.permissionsEditor.customKeyPlaceholder')}
            class="h-8 w-full max-w-[16rem] font-mono text-xs"
          />
          <Button
            testID={id("add-key")}
            variant="outline"
            size="xs"
            class="font-normal"
            onPress={addCustomKey}
            disabled={!customKeyDraft().trim()}
          >
            <Icon name="add" class="me-1 size-4" />
            <Text>{t('settings.agents.page.permissionsEditor.actions.addKey')}</Text>
          </Button>
        </View>
      </SettingsSection>
    );
  };
}
