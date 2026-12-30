import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/components/icon/Icon';
import { SettingsChipGroup, SettingsFieldRow, SettingsSection } from '@/components/sections/shared/SettingsSection';
import { useUIStore } from '@/stores/useUIStore';
import { updateDesktopSettings } from '@/lib/persistence';
import {
  formatShortcutForDisplay,
  getCustomizableShortcutActions,
  getEffectiveShortcutBinding,
  isShortcutAvailable,
  isSingleChordShortcut,
  normalizeCombo,
  shortcutMatchesRecordedCombo,
  shortcutRegistry,
  UNASSIGNED_SHORTCUT,
  type ShortcutActionId,
  type ShortcutCombo,
  type CustomizableShortcutAction,
} from '@/lib/shortcuts';
import { usePanelTabShortcuts, useShortcutActionLabel } from '@/hooks/usePanelTabShortcuts';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { shortcutSearchItemId } from '@/lib/settings/search-shortcuts';
import { getDesktopMiniChatGlobalShortcut, getDesktopQuakeMode, setDesktopMiniChatGlobalShortcut, setDesktopQuakeModeShortcut } from '@/lib/desktop';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { ShortcutRecordingDialog, updateShortcutRecordingState } from './ShortcutRecordingDialog';


const CATEGORIES = ['session', 'models', 'panels', 'panelTabs', 'navigation', 'application'] as const;

const persistShortcutOverrides = (nextOverrides: Record<string, ShortcutCombo>) => {
  void updateDesktopSettings({ shortcutOverrides: nextOverrides });
};

const ResetAllShortcutsButton: React.FC = () => {
  const { t } = useI18n();
  const hasOverrides = useUIStore((state) => Object.keys(state.shortcutOverrides).length > 0);
  const resetAllShortcutOverrides = useUIStore((state) => state.resetAllShortcutOverrides);
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      {hasOverrides ? <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0"
        onClick={() => {
          void confirm({
            title: t('settings.openchamber.keyboardShortcuts.resetAllDialog.title'),
            message: t('settings.openchamber.keyboardShortcuts.resetAllDialog.message'),
            action: t('settings.openchamber.keyboardShortcuts.resetAllDialog.action'),
            destructive: true,
          }).then((confirmed) => {
            if (!confirmed) return;
            resetAllShortcutOverrides();
            persistShortcutOverrides({});
          });
        }}
      >
        {t('settings.openchamber.keyboardShortcuts.actions.resetAll')}
      </Button> : null}
      {dialog}
    </>
  );
};

export const KeyboardShortcutsSettings: React.FC = () => {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const overviewFeatureAvailable = useUIStore((state) => state.overviewFeatureAvailable);
  const setShortcutOverride = useUIStore((state) => state.setShortcutOverride);
  const clearShortcutOverride = useUIStore((state) => state.clearShortcutOverride);
  const [editingAction, setEditingAction] = React.useState<CustomizableShortcutAction | null>(null);
  const [query, setQuery] = React.useState('');
  const [assignmentFilter, setAssignmentFilter] = React.useState<'all' | 'assigned' | 'unassigned'>('all');
  const [keyFilterChords, setKeyFilterChords] = React.useState<ShortcutCombo[]>([]);
  const keyFilter = keyFilterChords.length > 0 ? normalizeCombo(keyFilterChords.join(' ')) : null;
  const [recordingKey, setRecordingKey] = React.useState(false);
  const [searchFocused, setSearchFocused] = React.useState(false);
  const capturingKeys = recordingKey && searchFocused;
  React.useEffect(() => (capturingKeys ? shortcutRegistry.suspend() : undefined), [capturingKeys]);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const [globalMiniChatCombo, setGlobalMiniChatCombo] = React.useState<ShortcutCombo | null>(null);
  const refreshGlobalMiniChatCombo = React.useCallback(() => {
    void getDesktopMiniChatGlobalShortcut()
      .then((status) => setGlobalMiniChatCombo(status?.combo ?? null))
      .catch(() => {});
  }, []);
  React.useEffect(() => {
    refreshGlobalMiniChatCombo();
  }, [refreshGlobalMiniChatCombo]);
  const [globalQuakeCombo, setGlobalQuakeCombo] = React.useState<ShortcutCombo | null>(null);
  const refreshGlobalQuakeCombo = React.useCallback(() => {
    void getDesktopQuakeMode()
      .then((status) => setGlobalQuakeCombo(status?.combo ?? null))
      .catch(() => {});
  }, []);
  React.useEffect(() => {
    refreshGlobalQuakeCombo();
  }, [refreshGlobalQuakeCombo]);

  const panelTabs = usePanelTabShortcuts();
  const actionLabel = useShortcutActionLabel();
  const actions = React.useMemo<CustomizableShortcutAction[]>(() => [
    ...getCustomizableShortcutActions()
      .filter((action) => action.category !== 'panelTabs' && isShortcutAvailable(action, overviewFeatureAvailable)),
    ...panelTabs.map((tab) => tab.action),
  ], [overviewFeatureAvailable, panelTabs]);
  if (editingAction && !actions.some((action) => action.id === editingAction.id)) {
    setEditingAction(null);
  }

  const save = (
    actionId: ShortcutActionId,
    combo: ShortcutCombo,
    replaceActionIds: readonly ShortcutActionId[] = [],
  ) => {
    const nextOverrides = { ...shortcutOverrides, [actionId]: combo };
    setShortcutOverride(actionId, combo);
    for (const replaceActionId of replaceActionIds) {
      if (replaceActionId === 'mini_chat_global') {
        void setDesktopMiniChatGlobalShortcut(null).then((status) => {
          if (status) setGlobalMiniChatCombo(status.combo);
        });
      } else if (replaceActionId === 'quake_mode_global') {
        void setDesktopQuakeModeShortcut(UNASSIGNED_SHORTCUT).then((status) => {
          if (status) setGlobalQuakeCombo(status.combo);
        });
      } else {
        nextOverrides[replaceActionId] = UNASSIGNED_SHORTCUT;
        setShortcutOverride(replaceActionId, UNASSIGNED_SHORTCUT);
      }
    }
    persistShortcutOverrides(nextOverrides);
  };
  const resetOne = (actionId: ShortcutActionId) => {
    const nextOverrides = { ...shortcutOverrides };
    delete nextOverrides[actionId];
    clearShortcutOverride(actionId);
    persistShortcutOverrides(nextOverrides);
  };
  const shortcutDisplay = (action: CustomizableShortcutAction): string => {
    const isPrefixStyle = 'prefixStyle' in action && action.prefixStyle;
    const combo = getEffectiveShortcutBinding(action, shortcutOverrides);
    const formatted = formatShortcutForDisplay(
      combo,
      t('settings.openchamber.keyboardShortcuts.unassigned'),
    );
    if (!isPrefixStyle || !combo || combo === UNASSIGNED_SHORTCUT) return formatted;
    const suffix = action.id === 'switch_session_tab'
      ? t('settings.openchamber.keyboardShortcuts.action.switch_session_tab.suffix')
      : t('settings.openchamber.keyboardShortcuts.action.switch_context_surface.suffix');
    return `${formatted}${suffix}`;
  };

  const recorderOverrides = { ...shortcutOverrides };
  if (globalMiniChatCombo) recorderOverrides.mini_chat_global = globalMiniChatCombo;
  if (globalQuakeCombo) recorderOverrides.quake_mode_global = globalQuakeCombo;

  const isAssigned = React.useCallback((action: CustomizableShortcutAction): boolean => {
    const combo = getEffectiveShortcutBinding(action, shortcutOverrides);
    return combo !== '' && combo !== UNASSIGNED_SHORTCUT;
  }, [shortcutOverrides]);

  const visibleActions = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return actions.filter((action) => {
      const assigned = isAssigned(action);
      if (assignmentFilter === 'assigned' && !assigned) return false;
      if (assignmentFilter === 'unassigned' && assigned) return false;
      if (keyFilter && !shortcutMatchesRecordedCombo(action, keyFilter, shortcutOverrides)) return false;
      if (!needle) return true;
      const label = actionLabel(action).toLowerCase();
      const idText = action.id.replace(/_/g, ' ');
      const combo = assigned ? getEffectiveShortcutBinding(action, shortcutOverrides).toLowerCase() : '';
      return label.includes(needle) || idText.includes(needle) || combo.includes(needle);
    });
  }, [actionLabel, actions, assignmentFilter, isAssigned, keyFilter, query, shortcutOverrides]);

  const hasVisibleActions = visibleActions.length > 0;
  const activeFilterLabel = keyFilter
    ? formatShortcutForDisplay(keyFilter)
    : query.trim() || t(`settings.openchamber.keyboardShortcuts.filter.${assignmentFilter}`);

  const visibleCategories = CATEGORIES.filter((category) =>
    visibleActions.some((action) => action.category === category),
  );

  return (
    <>
      <div className={cn('mb-6 flex flex-col items-start gap-3 @xl:max-w-[30.25rem]', hasVisibleActions && 'mb-10')}>
        <div className="relative w-full">
          <Icon
            name="search"
            className="pointer-events-none absolute inset-s-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          {keyFilter ? (
            <kbd className="pointer-events-none absolute inset-s-7 top-1/2 -translate-y-1/2 oc-tile-inset rounded-md px-1.5 py-0.5 typography-micro text-foreground">
              {formatShortcutForDisplay(keyFilter)}
            </kbd>
          ) : null}
          <Input
            ref={searchInputRef}
            value={query}
            readOnly={recordingKey}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onKeyDown={(event) => {
              if (recordingKey) {
                event.stopPropagation();
                if (event.nativeEvent.isComposing || event.repeat) return;
                event.preventDefault();
                if (event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                  setKeyFilterChords([]);
                  return;
                }
                const next = updateShortcutRecordingState(
                  { chords: keyFilterChords, livePreview: null, settled: keyFilterChords.length >= 2 },
                  {
                    altKey: event.altKey,
                    code: event.nativeEvent.code,
                    ctrlKey: event.ctrlKey,
                    isComposing: event.nativeEvent.isComposing,
                    key: event.key,
                    metaKey: event.metaKey,
                    repeat: event.repeat,
                    shiftKey: event.shiftKey,
                  },
                  'keydown',
                  2,
                  { recordBackspace: true },
                );
                setKeyFilterChords(next.chords);
                return;
              }
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                event.stopPropagation();
                setQuery('');
              }
            }}
            onKeyUp={(event) => {
              if (recordingKey) event.stopPropagation();
            }}
            placeholder={keyFilter ? '' : t('settings.common.sidebar.searchPlaceholder')}
            aria-label={t('settings.common.sidebar.searchPlaceholder')}
            className={cn(keyFilter ? 'ps-24' : 'ps-7', recordingKey ? 'pe-40' : 'pe-16')}
          />
          <div className="absolute inset-e-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            {recordingKey ? (
              <span className="me-1 rounded-[calc(5px*var(--oc-corners,1))] bg-muted px-1.5 py-0.5 typography-micro text-muted-foreground">
                {t('settings.openchamber.keyboardShortcuts.findByKey.recording')}
              </span>
            ) : null}
            {keyFilter || query ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t('settings.common.sidebar.clearSearch')}
                onClick={() => {
                  setKeyFilterChords([]);
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                <Icon name="close" className="size-3.5" aria-hidden />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(recordingKey && 'bg-interactive-selection text-interactive-selection-foreground hover:text-interactive-selection-foreground')}
              aria-pressed={recordingKey}
              aria-label={t('settings.openchamber.keyboardShortcuts.findByKey.button')}
              title={t('settings.openchamber.keyboardShortcuts.findByKey.button')}
              onClick={() => {
                setQuery('');
                setKeyFilterChords([]);
                setRecordingKey((current) => !current);
                searchInputRef.current?.focus();
              }}
            >
              <Icon name="keyboard" className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>
        <div className="flex w-full items-center justify-between gap-3">
          <SettingsChipGroup
            value={assignmentFilter}
            aria-label={t('settings.openchamber.keyboardShortcuts.title')}
            onChange={setAssignmentFilter}
            options={[
              { value: 'all', label: t('settings.openchamber.keyboardShortcuts.filter.all') },
              { value: 'assigned', label: t('settings.openchamber.keyboardShortcuts.filter.assigned') },
              { value: 'unassigned', label: t('settings.openchamber.keyboardShortcuts.filter.unassigned') },
            ]}
          />
          <ResetAllShortcutsButton />
        </div>
      </div>
      {!hasVisibleActions ? (
        <p className="px-2 py-6 text-center typography-meta text-muted-foreground">
          {t('settings.common.sidebar.noMatches', { query: activeFilterLabel })}
        </p>
      ) : null}
      {visibleCategories.map((category, visibleIndex) => {
        const categoryActions = visibleActions.filter((action) => action.category === category);
        const isFirstVisible = visibleIndex === 0;
        return (
          <SettingsSection
            key={category}
            settingsItem={isFirstVisible ? 'shortcuts.keyboard-shortcuts' : undefined}
            title={t(`settings.openchamber.keyboardShortcuts.category.${category}`)}
          >
            <div>
              {categoryActions.map((action) => (
                <SettingsFieldRow key={action.id} label={actionLabel(action)} settingsItem={shortcutSearchItemId(action.id)} controlClassName="flex-wrap">
                  <kbd
                    className="min-w-32 oc-tile-inset rounded-md px-2 py-1 text-center typography-meta text-foreground"
                  >
                    {shortcutDisplay(action)}
                  </kbd>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      refreshGlobalMiniChatCombo();
                      refreshGlobalQuakeCombo();
                      setEditingAction(action);
                    }}
                  >
                    {t('settings.openchamber.keyboardShortcuts.actions.edit')}
                  </Button>
                  {action.id in shortcutOverrides ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => resetOne(action.id)}
                    >
                      {t('settings.common.actions.reset')}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!isAssigned(action)}
                      onClick={() => save(action.id, UNASSIGNED_SHORTCUT)}
                    >
                      {t('settings.openchamber.keyboardShortcuts.actions.clear')}
                    </Button>
                  )}
                </SettingsFieldRow>
              ))}
            </div>
          </SettingsSection>
        );
      })}
      <ShortcutRecordingDialog
        action={editingAction}
        overrides={recorderOverrides}
        maxChords={editingAction && isSingleChordShortcut(editingAction) ? 1 : undefined}
        onSave={save}
        onOpenChange={(open) => {
          if (!open) setEditingAction(null);
        }}
      />
    </>
  );
};
