import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./mobile.css', import.meta.url), 'utf8');

interface ParsedRule {
  selector: string;
  body: string;
  atRules: string[];
  index: number;
}

const parseRules = (source: string): ParsedRule[] => {
  const rules: ParsedRule[] = [];
  const stack: Array<{ atRule: string | null }> = [];
  let cursor = 0;
  let tokenStart = 0;

  while (cursor < source.length) {
    if (source[cursor] === '/' && source[cursor + 1] === '*') {
      const end = source.indexOf('*/', cursor + 2);
      if (end === -1) break;
      cursor = end + 2;
      if (source.slice(tokenStart, cursor - (end + 2 - cursor)).trim() === '') tokenStart = cursor;
      continue;
    }
    if (source[cursor] === '{') {
      const header = source.slice(tokenStart, cursor).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
      if (header.startsWith('@')) {
        stack.push({ atRule: header });
        cursor += 1;
        tokenStart = cursor;
        continue;
      }
      const close = source.indexOf('}', cursor + 1);
      if (close === -1) break;
      rules.push({
        selector: header,
        body: source.slice(cursor + 1, close).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim(),
        atRules: stack.map((entry) => entry.atRule).filter((rule): rule is string => rule !== null),
        index: cursor,
      });
      cursor = close + 1;
      tokenStart = cursor;
      continue;
    }
    if (source[cursor] === '}') {
      stack.pop();
      cursor += 1;
      tokenStart = cursor;
      continue;
    }
    cursor += 1;
  }

  return rules;
};

const rules = parseRules(css);

describe('mobile browser safe-area rules', () => {
  test('populates --oc-safe-area-* tokens outside iOS-only and standalone-only guards', () => {
    const tokenRule = rules.find((rule) => (
      rule.selector.includes(':root.device-mobile:not(.desktop-runtime)')
      && rule.body.includes('--oc-safe-area-bottom: env(safe-area-inset-bottom, 0px)')
    ));
    expect(tokenRule).toBeDefined();
    expect(tokenRule?.atRules).toEqual([]);

    const capacitorRule = rules.find((rule) => (
      rule.selector === ':root.oc-capacitor-app.oc-platform-android'
      && rule.body.includes('--oc-safe-area-bottom: var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))')
    ));
    expect(capacitorRule).toBeDefined();
    expect(capacitorRule!.index).toBeGreaterThan(tokenRule!.index);
  });

  test('pads the resting non-iOS mobile browser composer by --oc-safe-area-bottom without affecting iOS Safari tabs or standalone PWAs', () => {
    const browserComposer = rules.find((rule) => (
      rule.selector === ':root:not(.desktop-runtime):not(.oc-capacitor-app):not(.oc-browser-keyboard-open) .oc-mobile-composer'
      && rule.body.includes('padding-bottom: calc(1rem + var(--oc-safe-area-bottom, 0px))')
    ));
    expect(browserComposer).toBeDefined();
    expect(browserComposer?.atRules).toEqual(['@supports not (-webkit-touch-callout: none)']);

    const standaloneComposer = rules.find((rule) => (
      rule.selector === ':root:not(.oc-capacitor-app):not(.oc-browser-keyboard-open) .oc-mobile-composer'
      && rule.body.includes('max(16px, var(--oc-safe-area-bottom, env(safe-area-inset-bottom, 0px)))')
    ));
    expect(standaloneComposer).toBeDefined();
    expect(standaloneComposer?.atRules).toEqual(['@media (display-mode: standalone)']);
    expect(standaloneComposer!.index).toBeGreaterThan(browserComposer!.index);
  });

  test('applies full bottom safe-area clearance to non-iOS browser surfaces and phone sheets', () => {
    const surfaceRule = rules.find((rule) => (
      rule.selector.includes(':root.mobile-pointer:not(.desktop-runtime):not(.oc-capacitor-app) .oc-bottom-safe-surface')
      && rule.body.includes('padding-bottom: var(--oc-safe-area-bottom)')
    ));
    expect(surfaceRule).toBeDefined();
    expect(surfaceRule?.atRules).toEqual(['@supports not (-webkit-touch-callout: none)']);

    const sheetRule = rules.find((rule) => (
      rule.selector.includes(':root.mobile-pointer:not(.desktop-runtime):not(.oc-capacitor-app) [data-slot="dialog-layer"][data-sheet] > [data-slot="dialog-content"]')
      && rule.body.includes('padding-bottom: calc(1rem + var(--oc-safe-area-bottom, 0px))')
    ));
    expect(sheetRule).toBeDefined();
    expect(sheetRule?.atRules).toEqual(['@supports not (-webkit-touch-callout: none)']);
  });
});
