import { onNextPaint } from './onNextPaint';

export const nextPaint = (): Promise<void> => new Promise((resolve) => {
  if (document.hidden) resolve();
  else onNextPaint(resolve);
});
