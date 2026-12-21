import type { Theme } from '@/types/theme';
import { themeListSchema } from '@/lib/theme/definition';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const MAX_CACHE_CHARS = 200_000;
const unconfirmed = new WeakSet<Theme>();

const cacheKey = (runtimeKey: string): string => `oc.custom-themes.v1.${runtimeKey}`;

const readStored = (runtimeKey: string): Theme[] => {
  try {
    const raw = getSafeStorage().getItem(cacheKey(runtimeKey));
    return raw ? themeListSchema.parse(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
};

export const readCachedCustomThemes = (runtimeKey: string): Theme[] => {
  const themes = readStored(runtimeKey);
  for (const theme of themes) unconfirmed.add(theme);
  return themes;
};

export const isUnconfirmedCustomTheme = (theme: Theme): boolean => unconfirmed.has(theme);

export const writeCachedCustomThemes = (
  runtimeKey: string,
  confirmedThemes: readonly Theme[],
  selectedIds: readonly string[],
  listConfirmed: boolean,
): void => {
  const stored = listConfirmed ? [] : readStored(runtimeKey);
  const selected = [...new Set(selectedIds)].flatMap((id) => (
    confirmedThemes.find((theme) => theme.metadata.id === id) ?? stored.find((theme) => theme.metadata.id === id) ?? []
  ));
  try {
    const storage = getSafeStorage();
    const serialized = JSON.stringify(selected);
    if (selected.length === 0 || serialized.length > MAX_CACHE_CHARS) storage.removeItem(cacheKey(runtimeKey));
    else if (storage.getItem(cacheKey(runtimeKey)) !== serialized) storage.setItem(cacheKey(runtimeKey), serialized);
  } catch {
    return;
  }
};

export const forgetCachedCustomTheme = (runtimeKey: string, themeId: string): void => {
  const remaining = readStored(runtimeKey).filter((theme) => theme.metadata.id !== themeId);
  writeCachedCustomThemes(runtimeKey, remaining, remaining.map((theme) => theme.metadata.id), true);
};
