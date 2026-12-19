import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";

export function createPanelClearance(report: (clearance: FloatingPanelClearance | null) => void) {
  const open = new Map<string, FloatingPanelClearance>();
  return (panel: string, clearance: FloatingPanelClearance | null) => {
    if (clearance) open.set(panel, clearance);
    else open.delete(panel);
    const shown = [...open.values()];
    report(shown.length === 0 ? null : {
      clearance: Math.max(...shown.map((item) => item.clearance)),
      tailReserve: Math.max(...shown.map((item) => item.tailReserve)),
    });
  };
}
