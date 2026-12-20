import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./mobile.css', import.meta.url), 'utf8');
const TOUCH = ':root.mobile-pointer:not(.desktop-runtime)';
const TOUCH_TARGET_PX = 36;

/** The declarations of the first rule whose selector is exactly `selector`, as a property map. */
const rule = (selector: string): Map<string, string> => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = css.match(new RegExp(`(?:^|\\n)\\s*${escaped} \\{([^}]*)\\}`))?.[1];
  if (body === undefined) throw new Error(`rule ${selector} not found`);
  return new Map(
    body.split(';')
      .map((declaration) => declaration.split(':').map((part) => part.trim()))
      .filter((pair): pair is [string, string] => pair.length === 2 && pair[0] !== ''),
  );
};

describe('row icon buttons on touch', () => {
  const button = rule(`${TOUCH} .oc-row-icon-button`);
  const hitArea = rule(`${TOUCH} .oc-row-icon-button::after`);

  // Fixed pixels, not rem or spacing tokens: the target must stay 36px when
  // the interface size or spacing setting shrinks the icon.
  test('the hit area is a full touch target at any interface size', () => {
    expect(button.get('min-width')).toBe(`${TOUCH_TARGET_PX}px`);
    expect(hitArea.get('height')).toBe(`${TOUCH_TARGET_PX}px`);
    expect(hitArea.get('top')).toBe(`calc(50% - ${TOUCH_TARGET_PX / 2}px)`);
  });

  // A hit area wider than the button would cover the label or file path
  // beside it, and the gap to them shrinks with the spacing setting.
  test('the hit area never reaches sideways past the button', () => {
    expect(hitArea.get('left')).toBe('0');
    expect(hitArea.get('right')).toBe('0');
    for (const property of ['inset', 'inset-inline', 'inset-inline-start', 'inset-inline-end', 'width']) {
      expect(hitArea.has(property)).toBe(false);
    }
  });
});

describe('inline choice controls on touch', () => {
  // A radio that can be unselected carries no radio role, so the role-based
  // exemptions of the touch-target floor do not see it; its class does.
  test('the touch-target floor leaves a choice radio out', () => {
    const selector = css.match(/(?:^|\n)(\s*[^\n{}]*button:not\(\[role="radio"\]\)[^\n{}]*),\s*\n/)?.[1];
    if (selector === undefined) throw new Error('button touch-target rule not found');
    expect(selector).toContain(':not(.oc-choice-radio)');
  });
});
