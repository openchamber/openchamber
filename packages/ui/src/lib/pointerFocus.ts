/** Spread on a large focusable area whose focus outline is for keyboard arrival only. */
export const FOCUS_REGION = { 'data-focus-region': '' } as const;

const installedOn = new WeakSet<Window>();

/**
 * Marks every focus region around a press with `data-pointer-focus`, which design-system.css
 * draws without an outline. Chromium turns `:focus-visible` on at the next key after a click,
 * and again when the window regains focus, so the mark stays until Tab brings focus back.
 */
export const installPointerFocus = (win: Window = window): void => {
  if (installedOn.has(win)) return;
  installedOn.add(win);
  let tabbing = false;

  win.addEventListener('pointerdown', (event) => {
    tabbing = false;
    if (!(event.target instanceof Element)) return;
    // A region inside another may pass the focus of a press on to the outer one, so both count as pressed.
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
