import { useI18nStore } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { syncAttribute } from '../dom';

type AppearanceObserver = { wrap?(): void; locale?(): void; hyphenation(): void };

export function syncHyphenation(element: HTMLElement, text: string): void {
  const enabled = useUIStore.getState().messageHyphenation;
  syncAttribute(element, 'data-message-hyphenation', enabled ? '' : undefined);
  const language = enabled && /\p{Script=Cyrillic}{4}/u.test(text.slice(0, 512))
    ? navigator.languages.find((tag) => /^(ru|uk|be|bg|mk|sr)(-|$)/i.test(tag))
    : undefined;
  syncAttribute(element, 'lang', language);
}

const appearanceObservers = new Set<AppearanceObserver>();
let stopAppearance: (() => void) | undefined;

export function subscribeAppearance(observer: AppearanceObserver): () => void {
  appearanceObservers.add(observer);
  if (!stopAppearance) {
    const wrap = useUIStore.subscribe((next, previous) => {
      if (next.messageHyphenation !== previous.messageHyphenation) {
        for (const listener of appearanceObservers) listener.hyphenation();
      }
      if (next.codeBlockLineWrap !== previous.codeBlockLineWrap || next.tableCellWrap !== previous.tableCellWrap) {
        for (const listener of appearanceObservers) listener.wrap?.();
      }
    });
    const locale = useI18nStore.subscribe((next, previous) => {
      if (next.dictionary !== previous.dictionary) {
        for (const listener of appearanceObservers) listener.locale?.();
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
