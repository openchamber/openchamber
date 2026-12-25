let openPopups = 0;
let layer: HTMLElement | null = null;

export const holdGlassRedrawGuard = (): (() => void) => {
  openPopups += 1;
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'oc-glass-redraw-guard';
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);
  }
  return () => {
    openPopups -= 1;
    if (openPopups > 0) return;
    layer?.remove();
    layer = null;
  };
};
