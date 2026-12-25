export const isOfflineOrHidden = (): boolean => {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  return offline || hidden;
};
