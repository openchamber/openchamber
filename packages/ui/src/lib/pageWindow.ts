export const pageWindow = (): Pick<typeof window, 'location' | 'history'> => (
  window.location?.href === 'about:blank' && window.parent ? window.parent : window
);
