export const FOCUS_REGION = { 'data-focus-region': '' } as const;

const installedOn = new WeakSet<Window>();

export const installPointerFocus = (win: Window = window): void => {
  if (installedOn.has(win)) return;
  installedOn.add(win);
  let tabbing = false;

  win.addEventListener('pointerdown', (event) => {
    tabbing = false;
    if (!(event.target instanceof Element)) return;
    for (let region = event.target.closest('[data-focus-region]'); region; region = region.parentElement?.closest('[data-focus-region]') ?? null) {
      region.setAttribute('data-pointer-focus', '');
    }
  }, true);
  win.addEventListener('keydown', (event) => {
    tabbing = event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey;
  }, true);
  win.addEventListener('focusin', (event) => {
    if (tabbing && event.target instanceof Element) event.target.removeAttribute('data-pointer-focus');
  }, true);
};
