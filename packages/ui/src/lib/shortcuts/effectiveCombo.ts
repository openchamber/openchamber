import { normalizeCombo, isValidShortcutCombo, UNASSIGNED_SHORTCUT, type ShortcutCombo } from './combo';
import { SHORTCUT_SCHEMA } from './config';
import { z } from 'zod';

const shortcutOverride = z.string();

export function getShortcutAction(id: string): (typeof SHORTCUT_SCHEMA)[number] | undefined {
  return SHORTCUT_SCHEMA.find((action) => action.id === id);
}

export function getEffectiveShortcutCombo(
  actionId: string,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  const action = getShortcutAction(actionId);
  if (!action) return '';
  const defaultBinding = action.defaultBinding === UNASSIGNED_SHORTCUT ? '' : action.defaultBinding;
  if (!action.customizable) return defaultBinding;

  const override = overrides?.[actionId];
  if (override != null) {
    const binding = shortcutOverride.safeParse(override);
    if (!binding.success) return defaultBinding;
    const normalized = normalizeCombo(binding.data);
    if (normalized === UNASSIGNED_SHORTCUT) return '';
    if (isValidShortcutCombo(normalized)) return normalized;
  }

  return defaultBinding;
}
