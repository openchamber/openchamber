const GUARD_ATTRIBUTE = 'data-glass-redraw-guard';

let openPopups = 0;

export const holdGlassRedrawGuard = (): (() => void) => {
  openPopups += 1;
  document.documentElement.setAttribute(GUARD_ATTRIBUTE, '');
  return () => {
    openPopups -= 1;
    if (openPopups === 0) document.documentElement.removeAttribute(GUARD_ATTRIBUTE);
  };
};
