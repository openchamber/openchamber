import { describe, expect, test } from 'bun:test';

import { derivedLeadAvatar, LEAD_BOT_KEYS, LEAD_COLOR_KEYS, leadColorValue, resolveLeadAvatar, shuffledLeadAvatar } from './leadAvatar';

const marks = Array.from({ length: 2000 }, (_, index) => 1_764_000_000_000 + index * 7919);

describe('lead avatar', () => {
  test('the same mark time gives the same face on every call', () => {
    for (const at of marks.slice(0, 50)) expect(derivedLeadAvatar(at)).toEqual(derivedLeadAvatar(at));
  });

  test('derived faces spread over every bot and every theme color key', () => {
    const icons = new Set<string>();
    const colors = new Set<string | null>();
    for (const at of marks) {
      const { icon, color } = derivedLeadAvatar(at);
      icons.add(icon);
      colors.add(color);
    }
    expect(icons.size).toBe(LEAD_BOT_KEYS.length);
    expect([...colors].sort()).toEqual([...LEAD_COLOR_KEYS].sort());
  });

  test('a color key paints with the theme variable of the same name', () => {
    expect(leadColorValue('function')).toBe('var(--syntax-function)');
  });

  test('a stored pick wins: a theme key, a hex the user chose, or no color, stored as none or missing', () => {
    expect(resolveLeadAvatar(1, { icon: 'cat', color: 'string' })).toEqual({ icon: 'cat', color: 'string' });
    expect(resolveLeadAvatar(1, { icon: 'cat', color: '#E5484D' })).toEqual({ icon: 'cat', color: '#e5484d' });
    expect(leadColorValue('#e5484d')).toBe('#e5484d');
    expect(resolveLeadAvatar(1, { icon: 'cat', color: 'none' })).toEqual({ icon: 'cat', color: null });
    expect(resolveLeadAvatar(1, { icon: 'cat' })).toEqual({ icon: 'cat', color: null });
  });

  test('an unknown stored bot or color falls back to the derived one, keeping the rest of the pick', () => {
    const derived = derivedLeadAvatar(1);
    expect(resolveLeadAvatar(1, { icon: 'dragon', color: 'type' })).toEqual({ icon: derived.icon, color: 'type' });
    for (const color of ['#3e63', 'variable', 'red', '']) expect(resolveLeadAvatar(1, { icon: 'cat', color })).toEqual({ icon: 'cat', color: derived.color });
    expect(resolveLeadAvatar(1, undefined)).toEqual(derived);
  });

  test('shuffle always lands on another pair with a theme color', () => {
    const current = derivedLeadAvatar(42);
    for (const roll of [0, 0.25, 0.5, 0.999999, 1]) {
      const next = shuffledLeadAvatar(current, () => roll);
      expect(next.icon !== current.icon || next.color !== current.color).toBe(true);
      expect(LEAD_COLOR_KEYS).toContain(next.color);
    }
    const muted = { icon: 'cat' as const, color: null };
    expect(LEAD_COLOR_KEYS).toContain(shuffledLeadAvatar(muted, () => 0).color);
  });
});
