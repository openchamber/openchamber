import { z } from 'zod';
import type { Theme, ThemeStates, ThemeStateVariant } from '../../types/theme';
import { mixColor, onColor, readableText, toHexColor, withOpacity } from './color';
import { resolveSyntaxTokens } from './syntax';

const COLOR_PATTERN = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\([\w#.,%\s/+()-]*\))$/i;
const LOADS_RESOURCE = /\b(?:url|image|image-set|cross-fade|element)\s*\(|@import/i;
const text = z.string().trim().min(1);
const color = text.refine((value) => COLOR_PATTERN.test(value) && !LOADS_RESOURCE.test(value), 'Expected a CSS colour');
const cssValue = z.string().refine((value) => !/[;{}<>\\]/.test(value) && !LOADS_RESOURCE.test(value), 'Unsupported CSS value');
const optionalColors = (keys: string[]) => z.record(z.string(), color).transform((values) => Object.fromEntries(Object.entries(values).filter(([key]) => keys.includes(key))));
const primary = z.object({ base: color, foreground: color.optional(), hover: color.optional(), active: color.optional(), muted: color.optional() });
const surface = z.object({ background: color, foreground: color, muted: color, mutedForeground: color, elevated: color, elevatedForeground: color.optional(), overlay: color.optional(), subtle: color.optional(), edge: color.optional() });
const interactive = z.object({ border: color, selection: color.optional(), selectionForeground: color.optional(), borderHover: color.optional(), borderFocus: color.optional(), focus: color.optional(), focusRing: color.optional(), cursor: color.optional(), hover: color.optional(), active: color.optional() });
const status = z.object({
  error: color, errorForeground: color.optional(), errorBackground: color.optional(), errorBorder: color.optional(),
  warning: color, warningForeground: color.optional(), warningBackground: color.optional(), warningBorder: color.optional(),
  success: color, successForeground: color.optional(), successBackground: color.optional(), successBorder: color.optional(),
  info: color, infoForeground: color.optional(), infoBackground: color.optional(), infoBorder: color.optional(),
});
const syntaxBase = z.object({ background: color.optional(), foreground: color.optional(), comment: color, keyword: color, string: color, number: color, function: color, variable: color, type: color, operator: color });
const roleName = z.string().regex(/^[A-Za-z][\w-]*$/);
const syntax = z.object({
  base: syntaxBase,
  tokens: z.record(roleName, color).optional(),
  highlights: z.record(roleName, color).optional(),
});
const pr = z.object({ open: color.optional(), draft: color.optional(), blocked: color.optional(), merged: color.optional(), closed: color.optional() });
const chat = optionalColors(['background', 'userMessageBackground', 'divider']);
const markdown = optionalColors(['link', 'linkHover', 'inlineCode', 'inlineCodeBackground', 'blockquote', 'blockquoteBorder', 'listMarker', 'bold', 'italic', 'strikethrough', 'hr']);
const tools = z.object({ border: color.optional(), icon: color.optional(), title: color.optional(), description: color.optional(), edit: optionalColors(['addedBackground', 'removedBackground', 'modifiedBackground', 'lineNumber']).optional() });
const colors = z.object({ primary, surface, interactive, status, syntax, pr: pr.optional(), chat: chat.optional(), markdown: markdown.optional(), tools: tools.optional() });
type Colors = z.output<typeof colors>;

const stateColors = z.object({
  primary: primary.partial(), surface: surface.partial(), interactive: interactive.partial(), status: status.partial(),
  pr, chat, markdown, tools,
}).partial();

const lenient = <T extends z.ZodType>(schema: T, field: string) => schema.optional().catch(({ input }) => {
  console.warn(`[themes] ignored ${field}:`, input);
  return undefined;
});
const between = (min: number, max: number) => z.number().min(min).max(max);
const edge = z.object({ color, width: z.number().int().min(0).max(4).optional() });
const shadow = z.object({ color, x: between(-32, 32).optional(), y: between(-32, 32).optional(), blur: between(0, 64).optional(), spread: between(-16, 16).optional() });
const pattern = z.object({ kind: z.enum(['grid', 'dots']), color, size: between(8, 128).optional() });
const position = z.enum(['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right']);
const gradientStop = z.object({ color, position: between(0, 100).optional() });
const gradientStops = z.array(gradientStop).min(2).max(16);
const gradient = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('linear'), angle: between(0, 360).optional(), stops: gradientStops }),
  z.object({ kind: z.literal('radial'), geometry: z.enum(['circle', 'ellipse']).optional(), position: position.optional(), stops: gradientStops }),
]);
const fill = (part: string) => z.object({ background: lenient(color, `parts.${part}.background`) });
const gradientFill = (part: string) => z.object({ gradient: lenient(gradient, `parts.${part}.gradient`) });
const rowLook = (name: string) => z.object({ background: lenient(color, `parts.sessionRow.${name}.background`), foreground: lenient(color, `parts.sessionRow.${name}.foreground`) });
const parts = z.object({
  chat: lenient(fill('chat'), 'parts.chat'),
  contextPanel: lenient(fill('contextPanel'), 'parts.contextPanel'),
  workStatus: lenient(fill('workStatus'), 'parts.workStatus'),
  sidebar: lenient(gradientFill('sidebar'), 'parts.sidebar'),
  header: lenient(gradientFill('header'), 'parts.header'),
  userMessage: lenient(z.object({
    background: lenient(color, 'parts.userMessage.background'),
    foreground: lenient(color, 'parts.userMessage.foreground'),
    border: lenient(edge, 'parts.userMessage.border'),
    accentEdge: lenient(edge, 'parts.userMessage.accentEdge'),
    corners: lenient(z.enum(['round', 'square']), 'parts.userMessage.corners'),
  }), 'parts.userMessage'),
  composer: lenient(z.object({
    background: lenient(color, 'parts.composer.background'),
    border: lenient(edge, 'parts.composer.border'),
    shadow: lenient(shadow, 'parts.composer.shadow'),
    focusBorderColor: lenient(color, 'parts.composer.focusBorderColor'),
    focusShadow: lenient(shadow, 'parts.composer.focusShadow'),
  }), 'parts.composer'),
  sessionRow: lenient(z.object({
    selectedBackground: lenient(color, 'parts.sessionRow.selectedBackground'),
    selectedForeground: lenient(color, 'parts.sessionRow.selectedForeground'),
    selectedEdge: lenient(edge, 'parts.sessionRow.selectedEdge'),
    busy: lenient(rowLook('busy'), 'parts.sessionRow.busy'),
    waiting: lenient(rowLook('waiting'), 'parts.sessionRow.waiting'),
    failed: lenient(rowLook('failed'), 'parts.sessionRow.failed'),
  }), 'parts.sessionRow'),
});
const windowTint = color.refine((value) => value === 'transparent' || toHexColor(value) !== null);
const backgroundLayers = {
  dim: lenient(between(0, 1), 'background.dim'),
  dimColor: lenient(color, 'background.dimColor'),
  pattern: lenient(pattern, 'background.pattern'),
};
const background = z.object({
  image: lenient(z.string().min(1), 'background.image'),
  fit: lenient(z.enum(['cover', 'contain', 'tile']), 'background.fit'),
  position: lenient(position, 'background.position'),
  ...backgroundLayers,
});
const variant = (name: string) => lenient(z.object({
  windowTint: lenient(windowTint, `${name}.windowTint`),
  colors: lenient(stateColors, `${name}.colors`),
  background: lenient(z.object(backgroundLayers), `${name}.background`),
  parts: lenient(parts, `${name}.parts`),
}), name);
const states = z.object({
  daypart: lenient(z.object({ morning: variant('states.daypart.morning'), day: variant('states.daypart.day'), evening: variant('states.daypart.evening'), night: variant('states.daypart.night') }), 'states.daypart'),
  agent: lenient(z.record(z.string().min(1), variant('states.agent')), 'states.agent'),
  activity: lenient(z.object({ busy: variant('states.activity.busy'), waiting: variant('states.activity.waiting'), failed: variant('states.activity.failed'), idle: variant('states.activity.idle') }), 'states.activity'),
});

const definition = z.object({
  metadata: z.object({ id: text, name: text, variant: z.enum(['light', 'dark']), description: z.string().default(''), version: z.string().default('1.0.0'), author: z.string().optional(), tags: z.array(z.string()).default([]) }),
  colors,
  config: z.object({ fonts: z.object({ sans: cssValue.optional(), mono: cssValue.optional(), heading: cssValue.optional() }).optional(), transitions: z.object({ fast: cssValue.optional(), normal: cssValue.optional(), slow: cssValue.optional() }).optional() }).optional(),
  corners: lenient(between(0, 2), 'corners'),
  windowTint: lenient(windowTint, 'windowTint'),
  background: lenient(background, 'background'),
  parts: lenient(parts, 'parts'),
  states: lenient(states, 'states'),
  backgroundImageRevision: z.string().min(1).optional(),
  fontFiles: z.object({ ui: z.string().optional(), code: z.string().optional() }).optional(),
  fontFileRevisions: z.object({ ui: z.string().min(1).optional(), code: z.string().min(1).optional() }).optional(),
});

export type ThemeDefinition = z.input<typeof definition>;

function mergeColors(base: Colors, state: z.output<typeof stateColors>): Colors {
  return {
    primary: { ...base.primary, ...state.primary },
    surface: { ...base.surface, ...state.surface },
    interactive: { ...base.interactive, ...state.interactive },
    status: { ...base.status, ...state.status },
    syntax: base.syntax,
    pr: state.pr ? { ...base.pr, ...state.pr } : base.pr,
    chat: state.chat ? { ...base.chat, ...state.chat } : base.chat,
    markdown: state.markdown ? { ...base.markdown, ...state.markdown } : base.markdown,
    tools: state.tools ? { ...base.tools, ...state.tools } : base.tools,
  };
}

type StateSource = NonNullable<z.output<typeof states>['agent']>[string];

function resolveStates(variantName: 'light' | 'dark', base: Colors, source: z.output<typeof states> | undefined): ThemeStates | undefined {
  if (!source) return undefined;
  const resolveVariant = (state: StateSource): ThemeStateVariant | undefined => state && {
    windowTint: state.windowTint,
    colors: state.colors && resolveColors(variantName, mergeColors(base, state.colors)),
    background: state.background,
    parts: state.parts,
  };
  const resolveGroup = (group: Partial<Record<string, StateSource>> | undefined) => group && Object.fromEntries(
    Object.entries(group).flatMap(([key, state]) => {
      const variant = resolveVariant(state);
      return variant ? [[key, variant]] : [];
    }),
  );
  return { daypart: resolveGroup(source.daypart), agent: resolveGroup(source.agent), activity: resolveGroup(source.activity) };
}

function resolveTheme(source: z.output<typeof definition>): Theme {
  const { metadata, colors: c, config, corners, background, parts, states: authoredStates, backgroundImageRevision, fontFiles, fontFileRevisions } = source;
  const theme: Theme = { metadata, colors: resolveColors(metadata.variant, c), config, corners, windowTint: source.windowTint, background, parts, states: resolveStates(metadata.variant, c, authoredStates) };
  if (background?.image && backgroundImageRevision) theme.backgroundImageRevision = backgroundImageRevision;
  if (fontFiles && (fontFiles.ui || fontFiles.code)) {
    theme.fontFiles = fontFiles;
    if (fontFileRevisions && (fontFileRevisions.ui || fontFileRevisions.code)) theme.fontFileRevisions = fontFileRevisions;
  }
  return theme;
}

function resolveColors(variantName: 'light' | 'dark', c: Colors): Theme['colors'] {
  const neutral = variantName === 'dark' ? '#ffffff' : '#000000';
  const p = c.primary.base;
  const s = { ...c.surface, elevatedForeground: c.surface.elevatedForeground ?? c.surface.foreground, overlay: c.surface.overlay ?? withOpacity('#000000', 0.6), subtle: c.surface.subtle ?? c.surface.muted };
  const selection = c.interactive.selection ?? withOpacity(s.foreground, 0.16);
  const base = { ...c.syntax.base, background: c.syntax.base.background ?? s.background, foreground: c.syntax.base.foreground ?? s.foreground };
  const statusFamily = (name: 'error' | 'warning' | 'success' | 'info') => ({
    base: c.status[name],
    foreground: c.status[`${name}Foreground`] ?? onColor(c.status[name], s.background),
    background: c.status[`${name}Background`] ?? withOpacity(c.status[name], 0.125),
    border: c.status[`${name}Border`] ?? withOpacity(c.status[name], 0.314),
  });
  const error = statusFamily('error'), warning = statusFamily('warning'), success = statusFamily('success'), info = statusFamily('info');
  const diffAdded = c.syntax.highlights?.diffAdded ?? success.base;
  const diffRemoved = c.syntax.highlights?.diffRemoved ?? error.base;
  const diffModified = c.syntax.highlights?.diffModified ?? info.base;
  const highlights = {
    diffAdded, diffAddedBackground: withOpacity(diffAdded, 0.125),
    diffRemoved, diffRemovedBackground: withOpacity(diffRemoved, 0.125),
    diffModified, diffModifiedBackground: withOpacity(diffModified, 0.125),
    lineNumber: s.mutedForeground, lineNumberActive: base.foreground,
    ...c.syntax.highlights,
  };
  const resolvedSyntax = { base, tokens: resolveSyntaxTokens({ base, tokens: c.syntax.tokens }), highlights };
  return {
      primary: { ...c.primary, foreground: c.primary.foreground ?? onColor(p, s.background), hover: c.primary.hover ?? mixColor(p, neutral, 0.9), active: c.primary.active ?? mixColor(p, neutral, 0.8) },
      surface: s,
      interactive: {
        borderHover: mixColor(c.interactive.border, s.foreground, 0.7), borderFocus: p, focus: p, focusRing: withOpacity(p, 0.5), cursor: base.foreground,
        hover: withOpacity(s.foreground, 0.07), active: withOpacity(s.foreground, 0.12),
        ...c.interactive, selection, selectionForeground: c.interactive.selectionForeground ?? readableText(s.foreground, selection, s.background),
      },
      status: {
        error: error.base, errorForeground: error.foreground, errorBackground: error.background, errorBorder: error.border,
        warning: warning.base, warningForeground: warning.foreground, warningBackground: warning.background, warningBorder: warning.border,
        success: success.base, successForeground: success.foreground, successBackground: success.background, successBorder: success.border,
        info: info.base, infoForeground: info.foreground, infoBackground: info.background, infoBorder: info.border,
      },
      pr: { open: success.base, draft: s.mutedForeground, blocked: warning.base, merged: variantName === 'dark' ? '#8957e5' : '#8250df', closed: error.base, ...c.pr },
      syntax: resolvedSyntax,
      chat: c.chat,
      markdown: c.markdown,
      tools: c.tools,
  };
}

export const themeSchema = definition.transform(resolveTheme);
export const requireTheme = themeSchema.parse;
export const themeListSchema = z.array(themeSchema.nullable().catch(null)).transform((themes) => themes.filter((theme): theme is Theme => theme !== null));

export function compactTheme(value: ThemeDefinition): ThemeDefinition {
  const source = definition.parse(value);
  const c = source.colors;
  const defaults = requireTheme({ metadata: source.metadata, colors: {
    primary: { base: c.primary.base },
    surface: { background: c.surface.background, foreground: c.surface.foreground, muted: c.surface.muted, mutedForeground: c.surface.mutedForeground, elevated: c.surface.elevated },
    interactive: { border: c.interactive.border },
    status: { error: c.status.error, warning: c.status.warning, success: c.status.success, info: c.status.info },
    syntax: { base: c.syntax.base },
  } });
  const equal = (a: string, b: string | undefined) => a.toLowerCase() === b?.toLowerCase();
  const prune = <T extends { [key: string]: string | undefined }>(values: T, inherited: { [key: string]: string | undefined }, keep: string[] = []): T => {
    const result = { ...values };
    for (const key of Object.keys(result)) {
      const v = result[key];
      if (v !== undefined && !keep.includes(key) && equal(v, inherited[key])) delete result[key];
    }
    return result;
  };
  c.primary = prune(c.primary, { ...defaults.colors.primary }, ['base']);
  c.surface = prune(c.surface, { ...defaults.colors.surface }, ['background', 'foreground', 'muted', 'mutedForeground', 'elevated']);
  c.interactive = prune(c.interactive, { ...defaults.colors.interactive }, ['border']);
  c.status = prune(c.status, { ...defaults.colors.status }, ['error', 'warning', 'success', 'info']);
  c.syntax.base = prune(c.syntax.base, { background: c.surface.background, foreground: c.surface.foreground }, ['comment', 'keyword', 'string', 'number', 'function', 'variable', 'type', 'operator']);
  if (c.syntax.tokens) {
    for (const key of Object.keys(c.syntax.tokens)) {
      const candidate = { ...c.syntax.tokens };
      delete candidate[key];
      const inherited = resolveSyntaxTokens({ base: defaults.colors.syntax.base, tokens: candidate });
      if (equal(c.syntax.tokens[key], new Map(Object.entries(inherited)).get(key))) delete c.syntax.tokens[key];
    }
    if (!Object.keys(c.syntax.tokens).length) delete c.syntax.tokens;
  }
  if (c.syntax.highlights) {
    const diffColors = ['diffAdded', 'diffRemoved', 'diffModified'];
    const inherited = requireTheme({ ...source, colors: { ...c, syntax: { base: c.syntax.base, tokens: c.syntax.tokens, highlights: Object.fromEntries(Object.entries(c.syntax.highlights).filter(([key]) => diffColors.includes(key))) } } });
    c.syntax.highlights = prune(c.syntax.highlights, inherited.colors.syntax.highlights ?? {}, diffColors);
  }
  if (c.pr) {
    const inherited = requireTheme({ ...source, colors: { ...c, pr: undefined } });
    c.pr = prune(c.pr, { ...inherited.colors.pr });
  }
  return source;
}
