import { isDesktopShell } from '@/lib/desktop';
import { isMacOS } from '@/lib/utils';
import {
  getShortcutConflict,
  heldSequenceChord,
  isValidShortcutCombo,
  normalizeCombo,
  parseShortcut,
  UNASSIGNED_SHORTCUT,
  type ShortcutCombo,
  type ShortcutConflict,
} from './bindings';
import { SHORTCUT_SCHEMA } from './config';
import { isPanelTabActionId, panelTabAction, savedPanelTabActionIds, type PanelTabShortcutAction } from './panelTabs';

export { SHORTCUT_SCHEMA } from './config';

type SchemaShortcutAction = (typeof SHORTCUT_SCHEMA)[number];
type CustomizableSchemaShortcutAction = Extract<SchemaShortcutAction, { customizable: true }>;
export type ShortcutAction = SchemaShortcutAction | PanelTabShortcutAction;
export type ShortcutActionId = ShortcutAction['id'];
export type ShortcutCategory = ShortcutAction['category'];
export type CustomizableShortcutAction = CustomizableSchemaShortcutAction | PanelTabShortcutAction;
export type ShortcutBindingConflictKind = ShortcutConflict | 'hidden-prefix';
export type ShortcutBindingConflict = {
  action: ShortcutAction;
  kind: ShortcutBindingConflictKind;
  hidden: boolean;
};

export function getShortcutAction(id: string): ShortcutAction | undefined {
  return SHORTCUT_SCHEMA.find((action) => action.id === id)
    ?? (isPanelTabActionId(id) ? panelTabAction(id) : undefined);
}

export function getCustomizableShortcutActions(): ReadonlyArray<CustomizableSchemaShortcutAction> {
  return SHORTCUT_SCHEMA.filter(
    (action): action is CustomizableSchemaShortcutAction => action.customizable,
  );
}

type ShortcutPlatform = { isDesktop: boolean; isMac: boolean };

function isShortcutAvailableOnPlatform(action: ShortcutAction, platform?: ShortcutPlatform): boolean {
  if (!('nativeMenu' in action) || 'withoutMenu' in action) return true;
  return (platform?.isDesktop ?? isDesktopShell()) && (action.nativeMenu === 'all' || !(platform?.isMac ?? isMacOS()));
}

export function isShortcutAvailable(
  action: ShortcutAction,
  overviewFeatureAvailable: boolean,
  platform?: ShortcutPlatform,
): boolean {
  if (action.id === 'open_overview' && !overviewFeatureAvailable) return false;
  return isShortcutAvailableOnPlatform(action, platform);
}

export function isSingleChordShortcut(action: ShortcutAction): boolean {
  return 'singleChord' in action || 'nativeMenu' in action;
}

export function getNativeMenuShortcutCombos(
  overrides?: Record<string, ShortcutCombo>,
): Record<string, ShortcutCombo> {
  return Object.fromEntries(SHORTCUT_SCHEMA
    .filter((action) => 'nativeMenu' in action)
    .map((action) => [action.id, getEffectiveShortcutCombo(action.id, overrides)]));
}

export function getEffectiveShortcutCombo(
  actionId: string,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  const action = getShortcutAction(actionId);
  if (!action) return '';
  const unassigned = action.defaultBinding === UNASSIGNED_SHORTCUT || ('withoutMenu' in action && !isDesktopShell());
  const defaultBinding = unassigned ? '' : action.defaultBinding;
  if (!action.customizable) return defaultBinding;

  const override = overrides?.[actionId];
  if (typeof override === 'string') {
    const normalized = normalizeCombo(override);
    if (normalized === UNASSIGNED_SHORTCUT) return '';
    if (isValidShortcutCombo(normalized)) return normalized;
  }

  return defaultBinding;
}

export function getEffectiveShortcutPrefix(
  actionId: string,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  const action = getShortcutAction(actionId);
  if (!action) return '';
  if (!action.customizable) return action.defaultBinding;

  const override = overrides?.[actionId];
  if (typeof override === 'string' && override.trim() !== '') {
    const normalized = normalizeCombo(override);
    if (normalized === UNASSIGNED_SHORTCUT) return UNASSIGNED_SHORTCUT;
    const chord = parseShortcut(normalized)?.chords[0];
    if (chord && (chord.modifiers.size > 0 || chord.key)) return normalized;
  }

  return action.defaultBinding;
}

export function getEffectiveShortcutBinding(
  action: ShortcutAction,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  return 'prefixStyle' in action && action.prefixStyle
    ? getEffectiveShortcutPrefix(action.id, overrides)
    : getEffectiveShortcutCombo(action.id, overrides);
}

export function shortcutMatchesRecordedCombo(
  action: ShortcutAction,
  recorded: ShortcutCombo,
  overrides?: Record<string, ShortcutCombo>,
): boolean {
  const binding = normalizeCombo(getEffectiveShortcutBinding(action, overrides));
  if (binding === recorded) return true;
  const [leader, secondChord] = binding.split(' ');
  if (secondChord) return recorded === `${leader} ${heldSequenceChord(leader, secondChord)}`;
  if (!('prefixStyle' in action && action.prefixStyle)) return false;
  const digitChord = /^(.+)\+(\d)$/.exec(recorded);
  if (digitChord?.[1] !== binding) return false;
  return action.id !== 'switch_session_tab' || digitChord[2] !== '0';
}

export function getShortcutBindingConflicts(
  actionId: ShortcutActionId,
  combo: ShortcutCombo,
  overrides?: Record<string, ShortcutCombo>,
  overviewFeatureAvailable = true,
  isPanelTabListed: (actionId: string) => boolean = () => true,
): ShortcutBindingConflict[] {
  const conflicts: ShortcutBindingConflict[] = [];
  const action = getShortcutAction(actionId);
  if (!action) return conflicts;
  for (const candidate of [...SHORTCUT_SCHEMA, ...savedPanelTabActionIds(overrides).map(panelTabAction)]) {
    if (candidate.id === actionId || !isShortcutAvailableOnPlatform(candidate)) continue;
    const kind = getShortcutConflict(combo, getEffectiveShortcutBinding(candidate, overrides));
    if (!kind) continue;
    const hidden = isPanelTabActionId(candidate.id)
      ? !isPanelTabListed(candidate.id)
      : !isShortcutAvailable(candidate, overviewFeatureAvailable);
    conflicts.push({ action: candidate, kind: kind === 'prefix' && hidden ? 'hidden-prefix' : kind, hidden });
  }
  return conflicts;
}
