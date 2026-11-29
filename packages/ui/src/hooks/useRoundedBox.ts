import React from 'react';

export type RoundedBox = {
  width: number;
  height: number;
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
};

const sameBox = (a: RoundedBox | null, b: RoundedBox): boolean => (
  a !== null
  && a.width === b.width
  && a.height === b.height
  && a.topLeft === b.topLeft
  && a.topRight === b.topRight
  && a.bottomRight === b.bottomRight
  && a.bottomLeft === b.bottomLeft
);

export function observeRoundedBox(element: HTMLElement, onChange: (box: RoundedBox) => void): () => void {
  let previous: RoundedBox | null = null;
  const measure = (width: number, height: number) => {
    const style = getComputedStyle(element);
    const next: RoundedBox = {
      width,
      height,
      topLeft: parseFloat(style.borderTopLeftRadius) || 0,
      topRight: parseFloat(style.borderTopRightRadius) || 0,
      bottomRight: parseFloat(style.borderBottomRightRadius) || 0,
      bottomLeft: parseFloat(style.borderBottomLeftRadius) || 0,
    };
    if (sameBox(previous, next)) return;
    previous = next;
    onChange(next);
  };
  measure(element.offsetWidth, element.offsetHeight);
  const observer = new ResizeObserver(([entry]) => {
    const size = entry?.borderBoxSize[0];
    if (size) measure(size.inlineSize, size.blockSize);
  });
  observer.observe(element, { box: 'border-box' });
  return () => observer.disconnect();
}

export function useRoundedBox<T extends HTMLElement>(): [React.RefCallback<T>, RoundedBox | null] {
  const [box, setBox] = React.useState<RoundedBox | null>(null);
  const ref = React.useCallback((element: T | null) => (
    element ? observeRoundedBox(element, (next) => setBox((previous) => sameBox(previous, next) ? previous : next)) : undefined
  ), []);
  return [ref, box];
}
