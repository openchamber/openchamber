import type { Theme } from '@/types/theme';
import { colorAlpha, contrastRatio, mixColor, opaqueColor } from './color';

const BACKGROUNDS = new Set([
  'surface.background', 'surface.muted', 'surface.elevated', 'surface.overlay', 'surface.subtle',
  'primary.hover', 'primary.active', 'primary.muted',
  'interactive.hover', 'interactive.active', 'interactive.selection',
]);

const isBackground = (path: string): boolean =>
  BACKGROUNDS.has(path) || path.endsWith('.background') || path.endsWith('Background');

export const opaqueSurface = (value: string): string =>
  value.trim().toLowerCase() === 'transparent' ? 'Canvas' : opaqueColor(value);

export function chromeSurface(theme: Theme): string {
  const { surface } = theme.colors;
  const canvas = opaqueSurface(surface.background);
  return theme.metadata.variant === 'dark'
    ? `color-mix(in oklab, ${opaqueSurface(surface.elevated)} 62%, ${canvas})`
    : canvas;
}

export function glassSurface(theme: Theme): string {
  const { surface } = theme.colors;
  const elevated = opaqueSurface(surface.elevated);
  if (theme.metadata.variant === 'dark') return elevated;
  const canvas = opaqueSurface(surface.background);
  return (contrastRatio(opaqueColor(surface.elevatedForeground), canvas) ?? 0) >= 4.5 ? canvas : elevated;
}

export function opaqueWindowTheme(theme: Theme): Theme {
  const opaqueRoles = <T extends { [K in keyof T]: string | undefined }>(roles: T, group: string): T => {
    const result = { ...roles };
    for (const key in result) {
      const value = result[key];
      if (value !== undefined && !isBackground(`${group}.${key}`) && !/^(?:border|focus|divider$|hr$)|(?:Border|Ring)$/.test(key)) {
        Reflect.set(result, key, opaqueColor(value));
      }
    }
    return result;
  };
  const { colors: c } = theme;
  const { edit, ...tools } = c.tools ?? {};
  return { ...theme, colors: {
    primary: opaqueRoles(c.primary, 'primary'),
    surface: opaqueRoles(c.surface, 'surface'),
    interactive: opaqueRoles(c.interactive, 'interactive'),
    status: opaqueRoles(c.status, 'status'),
    pr: c.pr && opaqueRoles(c.pr, 'pr'),
    syntax: {
      base: opaqueRoles(c.syntax.base, 'syntax.base'),
      tokens: c.syntax.tokens && opaqueRoles(c.syntax.tokens, 'syntax.tokens'),
      highlights: c.syntax.highlights && opaqueRoles(c.syntax.highlights, 'syntax.highlights'),
    },
    chat: c.chat,
    markdown: {
      ...opaqueRoles(c.markdown ?? {}, 'markdown'),
      linkHover: opaqueColor(c.markdown?.linkHover ?? c.primary.hover ?? c.primary.base),
      italic: c.markdown?.italic !== undefined
        ? opaqueColor(c.markdown.italic)
        : mixColor(opaqueColor(c.surface.foreground), opaqueSurface(c.surface.background), 0.9),
    },
    tools: c.tools && { ...opaqueRoles(tools, 'tools'), edit: edit && opaqueRoles(edit, 'tools.edit') },
  } };
}

export function hasWindowSurfaceAlpha(theme: Theme): boolean {
  const { background, muted, elevated } = theme.colors.surface;
  return [background, muted, elevated].some((value) => {
    const alpha = colorAlpha(value);
    return alpha !== null && alpha < 1;
  });
}

export function translucentWindowCSS(theme: Theme): string {
  const { surface } = theme.colors;
  const canvas = opaqueSurface(surface.background);
  const composer = chromeSurface(theme);
  return `

:root:root.desktop-runtime {
  background: transparent !important;
}

@layer base {
  :root:root.desktop-runtime body,
  :root:root.desktop-runtime #root:has([data-left-sidebar]) {
    background: transparent !important;
  }
}

#root .oc-workspace {
  background: var(--oc-window-tint, transparent);
  --sidebar: ${surface.muted};
}

#root [data-left-sidebar] ~ [data-page-scroll-lock] {
  background-color: ${surface.background};
}

:root {
  --oc-text-backdrop: ${canvas};
}

#root > *,
#root .oc-panel-edge > * {
  --background: transparent;
  --surface-background: transparent;
}

#root > * {
  --sidebar: ${surface.muted};
}

#root [data-sidebar-peek] {
  --sidebar: ${opaqueSurface(surface.muted)};
}

#root .oc-status-column {
  --background: ${surface.muted};
  --surface-background: ${surface.muted};
}

#root .oc-composer-surface {
  --oc-composer-background: ${composer};
  background-color: ${composer};${surface.background.trim().toLowerCase() === 'transparent' ? `
  --oc-composer-foreground: CanvasText;
  --foreground: CanvasText;
  color: CanvasText;` : ''}
}`;
}
