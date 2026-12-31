import { describe, expect, test } from 'bun:test';
import type { Theme } from '@/types/theme';
import { chatPalette, readableOnChat, type ActiveThemeStates } from './chatPalette';
import { contrastRatio } from './color';
import { getDefaultTheme, themes } from './themes';

const base = getDefaultTheme(true);
const dark: Theme = { ...base, colors: { ...base.colors, surface: { ...base.colors.surface, background: '#000000' } } };
const canvas = (look: Partial<Theme>, active: ActiveThemeStates = {}, inPanel = false) => (
  chatPalette({ ...dark, ...look }, active, inPanel)?.canvas ?? null
);

describe('chatPalette', () => {
  test('every built-in theme keeps status tones readable on its chat', () => {
    for (const theme of themes) {
      const palette = chatPalette(theme, {}, false);
      if (!palette) throw new Error(`No chat color for ${theme.metadata.id}`);
      for (const tone of Object.values(palette.status)) {
        expect(contrastRatio(readableOnChat(palette, tone) ?? '', palette.canvas)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('composites the dim layer and the chat fill over the surface', () => {
    expect(canvas({})).toBe('#000000');
    expect(canvas({ background: { dim: 0.5, dimColor: '#ffffff' } })).toBe('#808080');
    expect(canvas({ parts: { chat: { background: '#ffffff80' } } })).toBe('#808080');
    expect(canvas({ background: { dimColor: 'oklch(0.5 0.1 200)' } })).toBe('#000000');
  });

  test('has no color over artwork or see-through surfaces unless an opaque chat fill covers them', () => {
    const image = { image: 'forest.jpg' };
    const clear = { colors: { ...dark.colors, surface: { ...dark.colors.surface, background: '#00000080' } } };
    const pattern = { pattern: { kind: 'grid' as const, color: '#ffffff' } };
    for (const look of [{ background: image }, { background: pattern }, clear, { parts: { chat: { background: 'oklch(1 0 0)' } } }]) {
      expect(canvas(look)).toBeNull();
    }
    for (const look of [{ background: image }, { background: pattern }, clear]) {
      expect(canvas({ ...look, parts: { chat: { background: '#ffffff80' } } })).toBeNull();
      expect(canvas({ ...look, parts: { chat: { background: '#ffffff' } } })).toBe('#ffffff');
    }
  });

  test('a chat in the context panel sits on the panel fill, not on the artwork', () => {
    const look = { background: { image: 'forest.jpg' }, parts: { contextPanel: { background: '#ffffff' } } };
    expect(canvas(look)).toBeNull();
    expect(canvas(look, {}, true)).toBe('#ffffff');
    expect(canvas({ parts: { contextPanel: { background: '#ffffff80' } } }, {}, true)).toBeNull();
  });

  test('activity wins over agent and daypart, and a state keeps what it does not change', () => {
    const chat = (background: string) => ({ parts: { chat: { background } } });
    const surface = (background: string) => ({ colors: { ...dark.colors, surface: { ...dark.colors.surface, background } } });
    const states = {
      daypart: { night: chat('#111111') }, agent: { plan: chat('#222222') }, activity: { busy: chat('#333333'), idle: { windowTint: '#ffffff' } },
    };
    expect(canvas({ states }, { daypart: 'night', agent: 'plan', activity: 'busy' })).toBe('#333333');
    expect(canvas({ states }, { daypart: 'night', agent: 'plan', activity: 'idle' })).toBe('#222222');
    expect(canvas({ states }, { agent: 'constructor' })).toBe('#000000');
    const recolored = { daypart: { night: surface('#ffffff') }, activity: { busy: { colors: { ...dark.colors, status: { ...dark.colors.status, info: '#123456' } } } } };
    const palette = chatPalette({ ...dark, states: recolored }, { daypart: 'night', activity: 'busy' }, false);
    expect(palette).toMatchObject({ canvas: '#ffffff', status: { info: '#123456', success: dark.colors.status.success } });
  });
});
