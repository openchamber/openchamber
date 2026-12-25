import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { colorAlpha, opaqueColor } from './color';
import { requireTheme } from './definition';
import { CSSVariableGenerator } from './cssGenerator';
import { themes } from './themes';
import { hasWindowSurfaceAlpha } from './transparency';
import type { Theme } from '@/types/theme';

const originals = new Map<string, PropertyDescriptor | undefined>();
const dark = themes.find((theme) => theme.metadata.variant === 'dark') ?? themes[0];
const light = themes.find((theme) => theme.metadata.variant === 'light') ?? themes[0];

beforeEach(() => {
  const dom = new Window({ url: 'http://localhost' });
  for (const [name, value] of Object.entries({ window: dom, document: dom.document })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  originals.clear();
});

const withSurface = (theme: Theme, surface: Partial<Theme['colors']['surface']>): Theme =>
  requireTheme({ ...theme, colors: { ...theme.colors, surface: { ...theme.colors.surface, ...surface } } });

const applied = (theme: Theme, translucent = false): string => {
  new CSSVariableGenerator().apply(theme, translucent);
  return document.getElementById('opencode-theme-variables')?.textContent ?? '';
};

const translucentBlock = (css: string): string => css.slice(css.indexOf(':root:root.desktop-runtime'));

test('opaque windows emit no transparent background or text backdrop rules', () => {
  expect(applied(dark)).not.toContain('--oc-text-backdrop');
  expect(applied(light)).not.toContain(':root:root.desktop-runtime');
});

test('transparent windows keep authored background colours without an extra opacity curve', () => {
  for (const alpha of ['80', 'fe', 'ff']) {
    const theme = withSurface(dark, { background: `#101418${alpha}`, muted: `#202428${alpha}`, elevated: `#303438${alpha}` });
    const block = translucentBlock(applied(theme, true));
    expect(block).toContain(`--oc-text-backdrop: #101418;`);
    expect(block).toContain(`#root > * {\n  --sidebar: #202428${alpha};`);
    expect(block).toContain(`--background: #202428${alpha};\n  --surface-background: #202428${alpha};`);
    expect(block).toContain(`#root [data-sidebar-peek] {\n  --sidebar: #202428;`);
    expect(block).not.toContain('foreground');
    expect(/\bopacity\s*:/.test(block)).toBe(false);
  }
});

test('the composer keeps an opaque fill that its action disc follows in light and dark themes', () => {
  const lightBlock = translucentBlock(applied(withSurface(light, { background: '#f8f4ec80', elevated: '#e0dcd480' }), true));
  expect(lightBlock).toContain('#root .oc-composer-surface {\n  --oc-composer-background: #f8f4ec;\n  background-color: #f8f4ec;');

  const darkBlock = translucentBlock(applied(withSurface(dark, { background: '#10141880', elevated: '#30343880' }), true));
  expect(darkBlock).toContain('--oc-composer-background: color-mix(in oklab, #303438 62%, #101418);');
  expect(darkBlock).toContain('background-color: color-mix(in oklab, #303438 62%, #101418);');
});

test('a composer surface resolves the opaque fill over the transparent page variables', () => {
  const theme = withSurface(light, { background: '#f8f4ec80' });
  applied(theme, true);
  document.documentElement.classList.add('desktop-runtime');
  const host = document.createElement('div');
  host.id = 'root';
  const shell = document.createElement('div');
  const composer = document.createElement('div');
  composer.className = 'oc-composer-surface';
  shell.append(composer);
  host.append(shell);
  document.body.append(host);
  const style = window.getComputedStyle(composer);
  const shellStyle = window.getComputedStyle(shell);
  expect(shellStyle.getPropertyValue('--surface-background').trim()).toBe('transparent');
  expect(style.getPropertyValue('--oc-composer-background').trim()).toBe('#f8f4ec');
  expect(style.backgroundColor).toBe('#f8f4ec');

  for (const base of [light, dark]) {
    applied(withSurface(base, { background: 'transparent', muted: 'transparent', elevated: 'transparent' }), true);
    const untinted = window.getComputedStyle(composer);
    expect(untinted.getPropertyValue('--oc-composer-background')).not.toContain('rgb(from transparent');
    expect(untinted.getPropertyValue('--oc-composer-background')).toContain('Canvas');
    expect(untinted.getPropertyValue('--oc-composer-foreground').trim()).toBe('CanvasText');
  }
});

test('the sidebar composites against the transparent window, with the canvas painted only beside it', () => {
  const block = translucentBlock(applied(withSurface(dark, { background: '#10141880', muted: '#20242880' }), true));
  expect(block).toContain(':root:root.desktop-runtime #root:has([data-left-sidebar]) {\n    background: transparent !important;');
  document.documentElement.classList.add('desktop-runtime');
  const host = document.createElement('div');
  host.id = 'root';
  const row = document.createElement('div');
  row.className = 'oc-workspace';
  const sidebar = document.createElement('div');
  sidebar.setAttribute('data-left-sidebar', '');
  const content = document.createElement('div');
  content.setAttribute('data-page-scroll-lock', 'true');
  row.append(sidebar, content);
  host.append(row);
  document.body.append(host);
  expect(window.getComputedStyle(content).backgroundColor).toBe('#10141880');
  expect(window.getComputedStyle(sidebar).backgroundColor).not.toBe('#10141880');
  expect(window.getComputedStyle(row).getPropertyValue('--sidebar').trim()).toBe('#20242880');
  expect(window.getComputedStyle(row).getPropertyValue('--background').trim()).toBe('transparent');
});

test('a new palette replaces transparent rules and an opaque palette removes them', () => {
  const theme = withSurface(dark, { background: '#10141880' });
  applied(theme, true);
  expect(applied(theme, true).match(/--oc-text-backdrop/g)).toHaveLength(1);
  expect(applied(dark)).not.toContain('--oc-text-backdrop');
  expect(document.querySelectorAll('#opencode-theme-variables')).toHaveLength(1);
});

test('colour alpha is resolved, and unknown alpha is not treated as translucent', () => {
  const cases: Array<[string, number | null]> = [
    ['#123456', 1], ['#12345680', 128 / 255], ['rgb(1 2 3)', 1], ['rgba(1, 2, 3, 0.4)', 0.4],
    ['rgb(10% 20% 30% / 40%)', 0.4], ['hsl(210 50% 20%)', 1], ['hsl(210, 50%, 20%)', 1],
    ['hsl(210 50% 20% / 0.4)', 0.4], ['hsla(210, 50%, 20%, 0.5)', 0.5], ['oklch(0.5 0.1 200 / 30%)', 0.3],
    ['white', 1], ['rebeccapurple', 1], ['transparent', 0],
    ['color-mix(in srgb, #123456 40%, transparent)', null], ['var(--x)', null], ['rgb(from red r g b / 0.5)', null],
  ];
  for (const [value, alpha] of cases) {
    const resolved = colorAlpha(value);
    if (alpha === null) expect(resolved).toBeNull();
    else expect(resolved).toBeCloseTo(alpha, 3);
  }

  const opaque = (background: string) => withSurface(dark, { background, muted: '#202428', elevated: '#303438' });
  expect(hasWindowSurfaceAlpha(opaque('hsl(210 50% 20%)'))).toBe(false);
  expect(hasWindowSurfaceAlpha(opaque('black'))).toBe(false);
  expect(hasWindowSurfaceAlpha(opaque('color-mix(in srgb, #123456 40%, transparent)'))).toBe(false);
  expect(hasWindowSurfaceAlpha(opaque('hsl(210 50% 20% / 0.4)'))).toBe(true);
  expect(hasWindowSurfaceAlpha(opaque('#10141880'))).toBe(true);
  expect(opaqueColor('hsl(210 50% 20% / 0.4)')).toBe('rgb(from hsl(210 50% 20% / 0.4) r g b / 1)');
});

test('glass and window fills stay opaque and pair with the popup text', () => {
  const generate = (theme: Theme) => new CSSVariableGenerator().generate(theme);
  const translucent = { background: '#10141880', elevated: '#30343880' };
  expect(generate(withSurface(dark, translucent))).toContain('--oc-glass-surface: #303438;');
  expect(generate(withSurface(dark, translucent))).toContain('--oc-chrome-fill: color-mix(in oklab, #303438 62%, #101418);');

  const pale = { background: '#fdfcfa', elevated: '#e0dcd4', elevatedForeground: '#262521' };
  expect(generate(withSurface(light, pale))).toContain('--oc-glass-surface: #fdfcfa;');
  const darkPopups = { ...pale, elevated: '#202020', elevatedForeground: '#ffffff' };
  expect(generate(withSurface(light, darkPopups))).toContain('--oc-glass-surface: #202020;');
});
