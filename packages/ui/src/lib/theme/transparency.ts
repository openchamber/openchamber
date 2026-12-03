import type { Theme } from '@/types/theme';
import { opaqueColor, toHexColor, withOpacity } from './color';

const BACKGROUNDS = new Set([
  'surface.background', 'surface.muted', 'surface.elevated', 'surface.overlay', 'surface.subtle',
  'primary.hover', 'primary.active', 'primary.muted',
  'interactive.hover', 'interactive.active', 'interactive.selection',
]);

const isBackground = (path: string): boolean =>
  BACKGROUNDS.has(path) || path.endsWith('.background') || path.endsWith('Background');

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
    },
    tools: c.tools && { ...opaqueRoles(tools, 'tools'), edit: edit && opaqueRoles(edit, 'tools.edit') },
  } };
}

const scaleOpacity = (value: string, opacity: number): string => {
  const hex = toHexColor(value);
  if (!hex) return `color-mix(in srgb, ${value} ${opacity * 100}%, transparent)`;
  const alpha = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1;
  return withOpacity(hex, alpha * opacity);
};

export function hasWindowSurfaceAlpha(theme: Theme): boolean {
  const { background, muted, elevated } = theme.colors.surface;
  return [background, muted, elevated].some((value) => {
    const hex = toHexColor(value);
    return !hex || hex.length === 9 && parseInt(hex.slice(7), 16) < 255;
  });
}

export function translucentWindowCSS(theme: Theme, opacity: number): string {
  const { surface } = theme.colors;
  const background = scaleOpacity(surface.background, opacity);
  const muted = scaleOpacity(surface.muted, opacity === 1 ? 1 : opacity / 2);
  const elevated = scaleOpacity(surface.elevated, 0.1 + 0.9 * opacity);
  return `

:root:root.desktop-runtime {
  background: transparent !important;
}

@layer base {
  :root:root.desktop-runtime body {
    background: transparent !important;
  }
}

:root {
  --oc-text-backdrop: ${opaqueColor(surface.background)};
}

#root {
  --background: ${background};
  --surface-elevated: ${elevated};
}

#root .oc-glass-popover,
#root .oc-glass-tooltip {
  --surface-elevated: ${surface.elevated};
}

#root > *,
#root .oc-panel-edge > * {
  --background: transparent;
  --surface-background: transparent;
}

#root > * {
  --sidebar: ${muted};
}

#root [data-sidebar-peek] {
  --sidebar: ${surface.muted};
}

#root .oc-panel-edge:not([data-edge-floating]) {
  --background: ${muted};
  --surface-background: ${muted};
}`;
}
