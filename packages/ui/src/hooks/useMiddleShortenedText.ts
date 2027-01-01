import React from 'react';
import { shortenMiddle } from '@/lib/quickMessages';

const measureText = (element: HTMLElement): ((text: string) => number) | null => {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return null;
  const { font, letterSpacing } = getComputedStyle(element);
  context.font = font;
  const spacing = Number.parseFloat(letterSpacing) || 0;
  return (text) => context.measureText(text).width + spacing * text.length;
};

export function useMiddleShortenedText<T extends HTMLElement>(text: string, width: number): [React.RefObject<T | null>, string] {
  const ref = React.useRef<T>(null);
  const [shown, setShown] = React.useState(text);
  React.useLayoutEffect(() => {
    const element = ref.current;
    const measure = element && width > 0 ? measureText(element) : null;
    setShown(measure ? shortenMiddle(text, (candidate) => measure(candidate) <= width) : text);
  }, [text, width]);
  return [ref, shown];
}
