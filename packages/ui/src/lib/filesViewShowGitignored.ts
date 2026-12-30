import React from 'react';

import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import { updateDesktopSettings } from '@/lib/persistence';

const SHOW_GITIGNORED_STORAGE_KEY = 'filesViewShowGitignored';
const SHOW_GITIGNORED_EVENT = 'files-view-show-gitignored-change';

export const getFilesViewShowGitignored = (): boolean => {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const stored = getDeferredSafeStorage().getItem(SHOW_GITIGNORED_STORAGE_KEY);
    return stored === 'true';
  } catch {
    return false;
  }
};

const notifyFilesViewShowGitignoredChanged = () => {
  if (typeof window === 'undefined') {
    return;
  }
  window.dispatchEvent(new Event(SHOW_GITIGNORED_EVENT));
};

export const setFilesViewShowGitignored = (
  value: boolean,
  options: { persist?: boolean } = {}
) => {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    getDeferredSafeStorage().setItem(SHOW_GITIGNORED_STORAGE_KEY, value ? 'true' : 'false');
    notifyFilesViewShowGitignoredChanged();
  } catch {
    // ignore storage errors
  }

  if (options.persist !== false) {
    void updateDesktopSettings({ filesViewShowGitignored: value });
  }
};

export const useFilesViewShowGitignored = (): boolean => {
  const [showGitignored, setShowGitignored] = React.useState(getFilesViewShowGitignored);

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleChange = () => {
      setShowGitignored(getFilesViewShowGitignored());
    };

    window.addEventListener('storage', handleChange);
    window.addEventListener(SHOW_GITIGNORED_EVENT, handleChange);
    return () => {
      window.removeEventListener('storage', handleChange);
      window.removeEventListener(SHOW_GITIGNORED_EVENT, handleChange);
    };
  }, []);

  return showGitignored;
};
