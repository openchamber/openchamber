import { useLayoutEffect, useState } from "react";
import { PopupOverlayScrollbar } from "@/components/ui/AttachedOverlayScrollbar";
import { useUIStore } from "@/stores/useUIStore";

export function AttachedOverlayScrollbarFixture() {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const store = useUIStore.getState();
    const previous = store.alwaysShowScrollbars;
    store.setAlwaysShowScrollbars(true);
    return () => store.setAlwaysShowScrollbars(previous);
  }, []);
  useLayoutEffect(() => {
    target?.parentElement?.querySelector('[data-overlay-scrollbar-thumb="vertical"]')?.setAttribute("data-testid", "thumb");
  }, [target]);
  return (
    <div className="p-4"><div className="relative flex flex-col" style={{ width: 208, height: 192 }}>
      <div data-testid="header" className="h-8">Header</div>
      <div ref={setTarget} data-testid="target" className="min-h-0 flex-1 overflow-y-auto bg-surface-elevated">
        {Array.from({ length: 30 }, (_, index) => <div key={index} data-testid={`line-${index + 1}`} className="h-6">{`Line ${index + 1}`}</div>)}
      </div>
      <PopupOverlayScrollbar scroller={target} />
    </div></div>
  );
}
