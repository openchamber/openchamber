import { resolveSettingsSlug, type SettingsPageSlug } from '@/lib/settings/metadata';

export const SETTINGS_DETAIL_HISTORY_KEY = '__openchamberSettingsDetail';
type SettingsDetailHistoryEntry = {
  page: SettingsPageSlug;
  stage: 'page-content';
};

interface SettingsDetailHistoryCandidate {
  page?: string | null;
  stage?: 'page-content' | null;
}

interface SettingsHistoryState {
  [SETTINGS_DETAIL_HISTORY_KEY]?: SettingsDetailHistoryCandidate | null;
}

export function getSettingsDetailHistoryEntry(state: SettingsHistoryState | null): SettingsDetailHistoryEntry | null {
  const detail = state?.[SETTINGS_DETAIL_HISTORY_KEY];
  if (detail?.page == null || detail.stage !== 'page-content') {
    return null;
  }

  return { page: resolveSettingsSlug(detail.page), stage: detail.stage };
}

export function getCurrentHistoryState(): SettingsHistoryState {
  const state: SettingsHistoryState | null = window.history.state;
  return state ?? {};
}
