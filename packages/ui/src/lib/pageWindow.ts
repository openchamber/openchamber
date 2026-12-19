export const pageWindow = (): Pick<typeof window, 'location' | 'history' | 'localStorage'> => (
  window.location?.href === 'about:blank' && window.parent ? window.parent : window
);
