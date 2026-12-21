type GuestPaneVisibility = { className: string | undefined; inert: boolean };

const SHOWN: GuestPaneVisibility = { className: undefined, inert: false };
// external: #6087 Chromium treats a cross-origin frame under display:none or visibility:hidden as hidden and reveals it blank.
const HIDDEN: GuestPaneVisibility = { className: 'opacity-0 pointer-events-none', inert: true };

const HIDDEN_WITHOUT_INERT: GuestPaneVisibility = { className: 'hidden', inert: false };

const supportsInert = (): boolean => {
  const prototype = globalThis.HTMLElement?.prototype;
  return prototype !== undefined && 'inert' in prototype;
};

export const guestPaneVisibility = (shown: boolean): GuestPaneVisibility => {
  if (shown) return SHOWN;
  return supportsInert() ? HIDDEN : HIDDEN_WITHOUT_INERT;
};
