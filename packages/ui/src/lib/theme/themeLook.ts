import type { Theme, ThemeBackground, ThemeEdge, ThemeGradient, ThemeParts, ThemeShadow, ThemeStateVariant } from '@/types/theme';
import { colorAlpha, opaqueColor } from './color';
import { themes } from './themes';

const POSITIONS = {
  center: 'center', top: 'center top', bottom: 'center bottom', left: 'left center', right: 'right center',
  'top-left': 'left top', 'top-right': 'right top', 'bottom-left': 'left bottom', 'bottom-right': 'right bottom',
} satisfies Record<NonNullable<ThemeBackground['position']>, string>;

const part = (name: string) => `[data-theme-part="${name}"]`;
const px = (value: number | undefined) => `${value ?? 0}px`;
const edgeLine = (edge: ThemeEdge) => `${px(edge.width ?? 1)} solid ${edge.color}`;
const shadowValue = (shadow: ThemeShadow) => `${px(shadow.x)} ${px(shadow.y)} ${px(shadow.blur)} ${px(shadow.spread)} ${shadow.color}`;

function gradientCss(gradient: ThemeGradient): string {
  const stops = gradient.stops.map(({ color, position }) => position === undefined ? color : `${color} ${position}%`).join(', ');
  if (gradient.kind === 'radial') return `radial-gradient(${gradient.geometry ?? 'ellipse'} at ${POSITIONS[gradient.position ?? 'center']}, ${stops})`;
  return `linear-gradient(${gradient.angle ?? 180}deg, ${stops})`;
}

type Rule = [selector: string, declarations: string[]];

const declarations = (entries: Array<[string, string | undefined]>) => entries
  .filter((entry): entry is [string, string] => entry[1] !== undefined)
  .map(([property, value]) => `${property}: ${value} !important;`);

function patternLayers(pattern: NonNullable<ThemeBackground['pattern']>): string[] {
  const size = `${pattern.size ?? 32}px ${pattern.size ?? 32}px`;
  if (pattern.kind === 'dots') return [`radial-gradient(${pattern.color} 1px, transparent 1.5px) 0 0 / ${size}`];
  return [
    `linear-gradient(${pattern.color} 1px, transparent 1px) 0 0 / ${size}`,
    `linear-gradient(90deg, ${pattern.color} 1px, transparent 1px) 0 0 / ${size}`,
  ];
}

const TINT = 'color-mix(in srgb, var(--oc-backdrop-dim-color, var(--surface-background)) var(--oc-backdrop-dim, 0%), transparent)';
const BACKDROP = `var(--oc-backdrop-pattern, none), linear-gradient(${TINT}, ${TINT}), var(--oc-backdrop-image, none)`;

function backgroundVariables(background: Partial<ThemeBackground>): string[] {
  const variables: string[] = [];
  if (background.pattern) variables.push(`--oc-backdrop-pattern: ${patternLayers(background.pattern).join(', ')};`);
  if (background.dim !== undefined) variables.push(`--oc-backdrop-dim: ${Math.round(background.dim * 100)}%;`);
  if (background.dimColor) variables.push(`--oc-backdrop-dim-color: ${background.dimColor};`);
  if (background.image) {
    const fit = background.fit ?? 'cover';
    const size = fit === 'tile' ? 'auto' : fit;
    variables.push(`--oc-backdrop-image: var(--theme-background-image, none) ${POSITIONS[background.position ?? 'center']} / ${size} ${fit === 'tile' ? 'repeat' : 'no-repeat'};`);
  }
  return variables;
}

const paintsBackdrop = (background: Partial<ThemeBackground> | undefined) => Boolean(background && (background.image || background.pattern || background.dim));

function partRules(parts: ThemeParts): Rule[] {
  const rules: Rule[] = [];
  const add = (selector: string, entries: Array<[string, string | undefined]>) => {
    const list = declarations(entries);
    if (list.length > 0) rules.push([selector, list]);
  };
  const sidebarGradient = parts.sidebar?.gradient;
  if (sidebarGradient) {
    add(part('sidebar'), [
      ['--sidebar', 'transparent'],
      ['background-image', gradientCss(sidebarGradient)],
      ['background-repeat', 'no-repeat'],
      ['background-size', '100% 100%'],
    ]);
  }
  const headerGradient = parts.header?.gradient;
  if (headerGradient) {
    add(part('header'), [
      ['background-image', gradientCss(headerGradient)],
      ['background-repeat', 'no-repeat'],
      ['background-size', '100% 100%'],
    ]);
  }
  add(part('chat'), [['background-color', parts.chat?.background]]);
  const panel = parts.contextPanel?.background;
  if (panel) {
    // The card paints the tint once. Nested canvas fills must not stack its alpha.
    add(part('context-panel'), [['background-color', panel], ['--background', colorAlpha(panel) === 1 ? panel : 'transparent']]);
  }

  if (parts.workStatus?.background) {
    const workStatus = `${part('work-status')}:not(.oc-status-column)`;
    add(workStatus, [['background-color', parts.workStatus.background]]);
    add(`${workStatus} .oc-glass-panel`, [['background-color', 'transparent'], ['backdrop-filter', 'none']]);
  }

  const message = parts.userMessage;
  if (message) {
    const square = message.corners === 'square';
    const round = message.corners === 'round';
    add(part('user-message'), [
      ['background-color', message.background],
      ['color', message.foreground],
      ['--foreground', message.foreground],
      ['--surface-foreground', message.foreground],
      ['border', message.border ? edgeLine(message.border) : message.accentEdge ? '0 solid transparent' : undefined],
      ['border-inline-start', message.accentEdge ? edgeLine(message.accentEdge) : undefined],
      ['border-radius', square ? '0' : round ? 'var(--radius-xl) var(--radius-xl) var(--radius-sm) var(--radius-xl)' : undefined],
    ]);
  }

  const composer = parts.composer;
  if (composer) {
    add(part('composer'), [
      ['background-color', composer.background],
      ['backdrop-filter', composer.background ? 'none' : undefined],
      ['border', composer.border ? edgeLine(composer.border) : undefined],
      ['box-shadow', composer.shadow ? shadowValue(composer.shadow) : undefined],
    ]);
    add(`${part('composer')}:focus-within`, [
      ['border-color', composer.focusBorderColor],
      ['box-shadow', composer.focusShadow ? shadowValue(composer.focusShadow) : undefined],
    ]);
  }

  const row = parts.sessionRow;
  if (row) {
    const selected = `${part('session-row')}[aria-current="page"]`;
    for (const activity of ['busy', 'waiting', 'failed'] as const) {
      const look = row[activity];
      add(`${part('session-row')}[data-session-activity="${activity}"]`, [['background-color', look?.background], ['color', look?.foreground], ['--foreground', look?.foreground]]);
    }
    add(selected, [
      ['background-color', row.selectedBackground],
      ['--interactive-selection', row.selectedBackground],
      ['color', row.selectedForeground],
      ['--foreground', row.selectedForeground],
      ['--interactive-selection-foreground', row.selectedForeground],
    ]);
    if (row.selectedEdge) {
      const width = px(row.selectedEdge.width ?? 1);
      const line = (side: string) => `linear-gradient(to ${side}, ${row.selectedEdge?.color} ${width}, transparent ${width})`;
      add(selected, [['background-image', line('right')]]);
      add(`:root[dir="rtl"] ${selected}`, [['background-image', line('left')]]);
    }
  }
  return rules;
}

function changedVariables(theme: Theme, colors: Theme['colors'], generate: (theme: Theme) => string): string[] {
  const base = new Set(generate(theme).split('\n'));
  return generate({ ...theme, colors }).split('\n').filter((line) => line.trim() && !base.has(line));
}

function lookRules(theme: Theme, look: ThemeStateVariant & { background?: Partial<ThemeBackground> }, generate: (theme: Theme) => string): Rule[] {
  const rules: Rule[] = [];
  if (look.colors) {
    const variables = changedVariables(theme, look.colors, generate).map((line) => line.trim());
    if (variables.length > 0) rules.push(['', variables]);
  }
  const variables = look.background ? backgroundVariables(look.background) : [];
  if (look.windowTint) {
    const alpha = colorAlpha(look.windowTint) ?? 1;
    rules.push(['.oc-workspace', [
      `--oc-window-tint: ${look.windowTint};`,
      `--oc-shell-base: color-mix(in srgb, ${opaqueColor(look.windowTint)} ${alpha * 100}%, var(--oc-shell-default));`,
    ]]);
  }
  if (variables.length > 0) rules.push(['', variables]);
  const customCanvas = paintsBackdrop(look.background) || look.parts?.chat?.background;
  if (customCanvas) rules.push(['.chat-scroll-fade', ['display: none !important;']]);
  if (customCanvas || colorAlpha((look.colors ?? theme.colors).surface.background) !== 1) {
    rules.push(['.oc-chat-frame', ['--oc-transcript-fill: transparent;']]);
  }
  if (look.parts) rules.push(...partRules(look.parts));
  return rules;
}

const scoped = (scope: string, rules: Rule[]) => rules
  .map(([selector, list]) => {
    const target = selector.startsWith(':root') ? `:root${scope}${selector.slice(':root'.length)}` : `:root${scope} ${selector}`;
    return `${target.trimEnd()} {\n  ${list.join('\n  ')}\n}`;
  })
  .join('\n');

const attribute = (name: string, value: string) => `[${name}=${JSON.stringify(value)}]`;

export function themeLookCss(theme: Theme, generate: (theme: Theme) => string): string {
  const blocks: string[] = [];
  if (themes.includes(theme)) {
    const activeTab = '.session-tabs-scroll [role="tab"][aria-selected="true"]';
    blocks.push(`:root [data-left-sidebar] [data-session-row-box].oc-selected,
:root ${activeTab} {
  background-color: color-mix(in srgb, var(--surface-foreground) ${theme.metadata.variant === 'light' ? '7%' : '13%'}, transparent);
  background-image: none;
}`);
    const title = theme.parts?.sessionRow?.selectedForeground;
    if (title) blocks.push(`:root ${activeTab} { --interactive-selection-foreground: ${title}; }`);
  }
  if (theme.corners !== undefined && theme.corners !== 1) blocks.push(`:root {\n  --oc-corners: ${theme.corners} !important;\n}`);
  const states = theme.states;
  const groups: Array<[string, Record<string, ThemeStateVariant | undefined> | undefined]> = [
    ['data-oc-daypart', states?.daypart],
    ['data-oc-agent', states?.agent],
    ['data-oc-activity', states?.activity],
  ];
  const variants = groups.flatMap(([name, group]) => Object.entries(group ?? {}).flatMap(([value, variant]) => variant ? [{ scope: attribute(name, value), variant }] : []));
  if (paintsBackdrop(theme.background) || variants.some(({ variant }) => paintsBackdrop(variant.background))) {
    blocks.push(`:root ${part('backdrop')} {\n  background: ${BACKDROP};\n}`);
  }
  const base = scoped('', lookRules(theme, { windowTint: theme.windowTint, background: theme.background, parts: theme.parts }, generate));
  if (base) blocks.push(base);
  for (const { scope, variant } of variants) {
    const css = scoped(scope, lookRules(theme, variant, generate));
    if (css) blocks.push(css);
  }
  return blocks.join('\n\n');
}

let look: { document: Document; sheet: CSSStyleSheet; css: string | null } | null = null;

export function applyThemeLook(theme: Theme, generate: (theme: Theme) => string): void {
  const view = document.defaultView;
  if (!view || !('adoptedStyleSheets' in document)) return;
  if (look?.document !== document) look = { document, sheet: new view.CSSStyleSheet(), css: null };
  const css = themeLookCss(theme, generate);
  if (css === look.css) return;
  look.css = css;
  look.sheet.replaceSync(css);
  if (!document.adoptedStyleSheets.includes(look.sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, look.sheet];
}
