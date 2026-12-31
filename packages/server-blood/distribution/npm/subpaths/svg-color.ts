import { binding } from './native.js';
import type { QueryValue } from './lib/shared/http-contracts.js';

const insert = binding<(svg: string, start: number, color: string) => string>('spaces.svgColor');
export const injectSvgRootColor = (svg: string, color: string) => insert(svg, svg.search(/<svg\b/i), color);
export function themedLogoSvg(data: Buffer, theme: QueryValue | undefined) {
  const color = theme === 'light' ? '#111111' : theme === 'dark' ? '#f5f5f5' : null;
  return color && injectSvgRootColor(data.toString('utf8'), color);
}
