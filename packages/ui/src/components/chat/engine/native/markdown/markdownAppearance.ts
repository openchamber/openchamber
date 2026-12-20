import { useI18nStore } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';

type AppearanceObserver = { wrap(): void; locale(): void };

const appearanceObservers = new Set<AppearanceObserver>();
let stopAppearance: (() => void) | undefined;

export function subscribeAppearance(observer: AppearanceObserver): () => void {
  appearanceObservers.add(observer);
  if (!stopAppearance) {
    const wrap = useUIStore.subscribe((next, previous) => {
      if (next.codeBlockLineWrap !== previous.codeBlockLineWrap || next.tableCellWrap !== previous.tableCellWrap) {
        for (const listener of appearanceObservers) listener.wrap();
      }
    });
    const locale = useI18nStore.subscribe((next, previous) => {
      if (next.dictionary !== previous.dictionary) {
        for (const listener of appearanceObservers) listener.locale();
      }
    });
    stopAppearance = () => { wrap(); locale(); };
  }
  return () => {
    appearanceObservers.delete(observer);
    if (appearanceObservers.size === 0) {
      stopAppearance?.();
      stopAppearance = undefined;
    }
  };
}
