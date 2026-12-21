import React from 'react';

export const useFactsFit = (ref: React.RefObject<HTMLElement | null>): void => {
  const fittedRef = React.useRef<{ container: HTMLElement; text: string | null } | null>(null);
  const observedRef = React.useRef<{ container: HTMLElement; release: () => void } | null>(null);

  React.useLayoutEffect(() => {
    const container = ref.current;
    let newlyObserved = false;
    if (observedRef.current?.container !== container) {
      observedRef.current?.release();
      observedRef.current = container ? { container, release: observeFactsResizes(container) } : null;
      newlyObserved = Boolean(container);
    }
    if (!container) return;
    const fitted = fittedRef.current;
    if (fitted?.container === container && fitted.text === container.textContent) return;
    fittedRef.current = { container, text: container.textContent };
    if (!newlyObserved || !globalThis.ResizeObserver) {
      fitFacts(container);
    }
  });

  React.useEffect(() => () => {
    observedRef.current?.release();
    observedRef.current = null;
  }, []);
};

export const fitFacts = (container: HTMLElement): void => {
  const model = container.querySelector<HTMLElement>('[data-fact-model]');
  if (!model) return;

  const facts = Array.from(container.querySelectorAll<HTMLElement>('[data-fact-priority]'))
    .sort((left, right) => Number(left.dataset.factPriority) - Number(right.dataset.factPriority));

  for (const fact of facts) {
    if (fact.style.display !== '') fact.style.display = '';
  }

  const modelFits = () => model.scrollWidth <= model.clientWidth + 1;
  for (const fact of facts) {
    if (modelFits()) return;
    fact.style.display = 'none';
  }
};

export const observeFactsResizes = (container: HTMLElement): (() => void) => {
  let inCallback = false;
  const refit = () => {
    if (inCallback) return;
    inCallback = true;
    fitFacts(container);
    inCallback = false;
  };

  const fonts = globalThis.document?.fonts ?? null;
  window.addEventListener('resize', refit);
  fonts?.addEventListener('loadingdone', refit);
  const observer = new ResizeObserver(refit);
  observer.observe(container);
  if (container.parentElement) observer.observe(container.parentElement);
  return () => {
    window.removeEventListener('resize', refit);
    fonts?.removeEventListener('loadingdone', refit);
    observer.disconnect();
  };
};
