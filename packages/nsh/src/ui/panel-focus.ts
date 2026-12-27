let waiting: number | null = null;

export function cancelPanelFocus(): void {
  if (waiting === null) return;
  cancelAnimationFrame(waiting);
  waiting = null;
}

export function schedulePanelFocus(focus: () => void): void {
  cancelPanelFocus();
  waiting = requestAnimationFrame(() => {
    waiting = null;
    focus();
  });
}
