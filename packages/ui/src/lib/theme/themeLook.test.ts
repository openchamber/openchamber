import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { requireTheme } from './definition';
import { CSSVariableGenerator } from './cssGenerator';
import { themeLookCss } from './themeLook';
import type { ThemeDefinition } from './definition';

const minimal = {
  metadata: { id: 'look', name: 'Look', variant: 'dark' as const },
  colors: {
    primary: { base: '#ffcc66' },
    surface: { background: '#101010', foreground: '#eeeeee', muted: '#181818', mutedForeground: '#999999', elevated: '#202020' },
    interactive: { border: '#333333' },
    status: { error: '#ff6677', warning: '#ffcc66', success: '#88cc66', info: '#66aaff' },
    syntax: { base: { comment: '#999999', keyword: '#aa88ff', string: '#88cc66', number: '#ffcc66', function: '#66aaff', variable: '#eeeeee', type: '#66dddd', operator: '#ff6677' } },
  },
};

const generator = new CSSVariableGenerator();
const look = (extra: Partial<ThemeDefinition>) => themeLookCss(requireTheme({ ...minimal, ...extra }), (theme) => generator.generate(theme));

describe('theme look', () => {
  test('keeps the artwork visible between docked Work Status cards while filling the popover', () => {
    const window = new Window();
    const css = look({ background: { image: 'forest.jpg' }, parts: { workStatus: { background: '#19242a' } } });
    window.document.body.innerHTML = `<style>aside { background-color: transparent; } ${css}</style>
      <div class="oc-chat-frame"><aside data-theme-part="work-status" class="oc-status-column"></aside></div>`;
    const panel = window.document.querySelector('aside')!;
    expect(window.getComputedStyle(panel).backgroundColor).toBe('transparent');
    panel.classList.remove('oc-status-column');
    expect(window.getComputedStyle(panel).backgroundColor).toBe('#19242a');
  });

  test('draws nothing for a theme of colors only', () => {
    expect(look({})).toBe('');
  });

  test('shares explicit session colours with the active tab and leaves list selection alone', () => {
    const window = new Window();
    const css = look({
      parts: { sessionRow: { selectedBackground: '#315277', selectedForeground: '#fefefe' } },
    });
    const { document } = window;
    document.body.innerHTML = `<style>${css}</style>
      <div class="oc-selected session-row-raised"></div>
      <div class="session-tab-raised"></div>
      <div class="oc-selected"></div>`;
    expect(window.getComputedStyle(document.querySelector('div:last-child')!).backgroundColor).toBe('');
    for (const node of document.querySelectorAll('.session-row-raised, .session-tab-raised')) {
      const style = window.getComputedStyle(node);
      expect(style.backgroundColor).toBe('#315277');
      expect(style.color).toBe('#fefefe');
    }
  });

  test('paints a translucent context panel once even when its content fills the canvas', () => {
    const css = look({ parts: { contextPanel: { background: '#25252780' } } });
    expect(css).toContain('background-color: #25252780 !important;');
    expect(css).toContain('--background: transparent !important;');
  });

  test('keeps the window tint through a cache round trip and scopes activity overrides', () => {
    const theme = requireTheme({ ...minimal, windowTint: '#18406080', states: { activity: { busy: { windowTint: 'rgba(20, 40, 60, 0.75)' } } } });
    const css = look(JSON.parse(JSON.stringify(theme)));
    expect(css).toContain(':root .oc-workspace {\n  --oc-window-tint: #18406080;');
    expect(css).toContain(':root[data-oc-activity="busy"] .oc-workspace {\n  --oc-window-tint: rgba(20, 40, 60, 0.75);');
    expect(css).toContain('color-mix(in srgb, #14283c 75%, var(--oc-shell-default))');
  });

  test('paints sidebar and header gradients over the shared window surface', () => {
    const css = look({
      parts: {
        sidebar: { gradient: { kind: 'linear', angle: 180, stops: [{ color: '#f59e0b58' }, { color: '#f59e0b00', position: 90 }] } },
        header: { gradient: { kind: 'radial', geometry: 'circle', position: 'top-left', stops: [{ color: '#10b98140', position: 0 }, { color: '#10b98100', position: 100 }] } },
      },
    });
    expect(css).toContain(':root [data-theme-part="sidebar"] {\n  --sidebar: transparent !important;');
    expect(css).toContain('background-image: linear-gradient(180deg, #f59e0b58, #f59e0b00 90%) !important;');
    expect(css).toContain(':root [data-theme-part="header"] {\n  background-image: radial-gradient(circle at left top, #10b98140 0%, #10b98100 100%) !important;');
    expect(css).toContain('background-repeat: no-repeat !important;');
    expect(css).toContain('background-size: 100% 100% !important;');
  });

  test('a state can replace a part gradient under its attribute and defaults linear angle', () => {
    const css = look({
      parts: { sidebar: { gradient: { kind: 'linear', stops: [{ color: '#f59e0b58' }, { color: '#f59e0b00', position: 90 }] } } },
      states: { activity: { busy: { parts: { header: { gradient: { kind: 'linear', angle: 90, stops: [{ color: '#10b98140' }, { color: '#10b98100', position: 50 }] } } } } } },
    });
    expect(css).toContain('background-image: linear-gradient(180deg, #f59e0b58, #f59e0b00 90%) !important;');
    expect(css).toContain(':root[data-oc-activity="busy"] [data-theme-part="header"] {\n  background-image: linear-gradient(90deg, #10b98140, #10b98100 50%) !important;');
  });

  test('keeps custom chat backgrounds visible through the scrolling layer', () => {
    expect(look({ parts: { chat: { background: '#112233' } } })).toContain('--oc-transcript-fill: transparent;');
    expect(look({ states: { activity: { busy: { background: { dim: 0.5 } } } } }))
      .toContain(':root[data-oc-activity="busy"] .oc-chat-frame {\n  --oc-transcript-fill: transparent;');
  });

  test('paints the backdrop with pattern, dimming and picture, and drops the chat fades over it', () => {
    const css = look({ background: { image: 'forest.jpg', dim: 0.75, dimColor: '#090d0b', fit: 'tile', position: 'top-left', pattern: { kind: 'dots', color: '#ffffff10', size: 16 } } });
    expect(css).toContain(':root [data-theme-part="backdrop"] {\n  background: var(--oc-backdrop-pattern, none), linear-gradient(');
    expect(css).toContain('--oc-backdrop-pattern: radial-gradient(#ffffff10 1px, transparent 1.5px) 0 0 / 16px 16px;');
    expect(css).toContain('--oc-backdrop-dim: 75%;');
    expect(css).toContain('--oc-backdrop-dim-color: #090d0b;');
    expect(css).toContain('--oc-backdrop-image: var(--theme-background-image, none) left top / auto repeat;');
    expect(css).toContain(':root .chat-scroll-fade {\n  display: none !important;\n}');
  });

  test('a state changes only the variables its colors change, under its own attribute', () => {
    const css = look({ states: { activity: { busy: { colors: { primary: { base: '#fcee0a' } } } } } });
    const block = css.slice(css.indexOf(':root[data-oc-activity="busy"] {'));
    expect(block).toContain('--primary-base: #fcee0a;');
    expect(block).not.toContain('--surface-background');
    expect(css).not.toContain('chat-scroll-fade');
  });

  test('states change only the background fields they name, so two states at once keep both', () => {
    const css = look({ states: { daypart: { night: { background: { pattern: { kind: 'grid', color: '#00e5ff0a' } } } }, activity: { busy: { background: { dim: 0.5 } } } } });
    expect(css).toContain(':root[data-oc-daypart="night"] {\n  --oc-backdrop-pattern: linear-gradient(#00e5ff0a 1px');
    expect(css).toContain(':root[data-oc-activity="busy"] {\n  --oc-backdrop-dim: 50%;\n}');
    expect(css).toContain(':root [data-theme-part="backdrop"] {');
    expect(css).toContain(':root[data-oc-daypart="night"] .chat-scroll-fade');
    expect(css).not.toContain(':root .chat-scroll-fade');
  });

  test('applies states in order, daypart then agent then activity', () => {
    const css = look({ states: {
      activity: { waiting: { windowTint: '#300' } },
      agent: { plan: { windowTint: '#030' } },
      daypart: { morning: { windowTint: '#003' } },
    } });
    const order = ['data-oc-daypart="morning"', 'data-oc-agent="plan"', 'data-oc-activity="waiting"'].map((needle) => css.indexOf(needle));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test('legacy header, sidebar and rail fills cannot split the shared window tint', () => {
    const parts = { header: { background: '#abc123' }, sidebar: { background: '#123456' }, iconRail: { background: '#191a1c' } };
    const theme = requireTheme({
      ...minimal,
      background: { image: 'forest.jpg' },
      windowTint: '#18406080',
      parts,
      states: { activity: { busy: { parts } } },
    });
    const css = themeLookCss(theme, (value) => generator.generate(value));
    expect(css).toContain('--oc-window-tint: #18406080;');
    for (const part of Object.values(parts)) expect(css).not.toContain(part.background);
  });

  test('scales corners and draws the parts from their values', () => {
    const css = look({
      corners: 0,
      parts: {
        userMessage: { background: '#0b0b0b', foreground: '#f5e60a', corners: 'square' },
        composer: { border: { color: '#0b0b0b', width: 2 }, shadow: { color: '#000000d9', x: 6, y: 6 }, focusShadow: { color: '#e0123c', x: 6, y: 6 } },
        sessionRow: { selectedEdge: { color: '#fcee0a', width: 2 }, busy: { background: '#fcee0a14' } },
      },
    });
    expect(css).toContain('--oc-corners: 0 !important;');
    expect(css).toContain('--foreground: #f5e60a !important;');
    expect(css).toContain('border-radius: 0 !important;');
    expect(css).toContain(':root [data-theme-part="composer"]:focus-within {\n  box-shadow: 6px 6px 0px 0px #e0123c !important;\n}');
    expect(css).toContain(':root[dir="rtl"] [data-theme-part="session-row"][aria-current="page"] {\n  background-image: linear-gradient(to left, #fcee0a 2px, transparent 2px) !important;\n}');
    expect(css).toContain(':root [data-theme-part="session-row"][data-session-activity="busy"] {\n  background-color: #fcee0a14 !important;\n}');
  });
});
