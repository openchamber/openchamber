import type { BrowserAnnotationOverlayTheme } from './annotationOverlay';

const FALLBACK_OPAQUE_SURFACE = 'rgb(32, 32, 36)';

const FALLBACK: BrowserAnnotationOverlayTheme = {
  primary: 'rgb(59, 130, 246)',
  primarySoft: 'rgba(59, 130, 246, 0.16)',
  primaryContrast: 'rgb(255, 255, 255)',
  glassSurface: 'rgba(32, 32, 36, 0.78)',
  glassFilter: 'blur(26px) brightness(0.56) saturate(1.65)',
  border: 'rgba(255, 255, 255, 0.14)',
  text: 'rgb(244, 244, 245)',
  mutedText: 'rgba(244, 244, 245, 0.62)',
  danger: 'rgb(229, 72, 77)',
};

type Probe = {
  readonly read: (value: string) => string;
  readonly readVariable: (name: string) => string;
  readonly dispose: () => void;
};

const createProbe = (): Probe | null => {
  if (typeof document === 'undefined' || !document.body) return null;
  const element = document.createElement('div');
  element.setAttribute('aria-hidden', 'true');
  element.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;pointer-events:none';
  document.body.appendChild(element);
  return {
    read: (value: string): string => {
      element.style.backgroundColor = '';
      element.style.backgroundColor = value;
      const resolved = window.getComputedStyle(element).backgroundColor;
      return resolved && resolved !== 'rgba(0, 0, 0, 0)' ? resolved : '';
    },
    readVariable: (name: string): string => (
      window.getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    ),
    dispose: () => element.remove(),
  };
};

export const resolveAnnotationOverlayTheme = (): BrowserAnnotationOverlayTheme => {
  const probe = createProbe();
  if (!probe) return FALLBACK;

  try {
    const read = (token: string, fallback: string): string => probe.read(`var(${token})`) || fallback;
    const glassColor = 'var(--oc-glass-surface, var(--surface-elevated))';
    const opaqueGlass = window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches ?? false;
    const mix = (token: string, percent: number, fallback: string): string => (
      probe.read(`color-mix(in srgb, var(${token}) ${percent}%, transparent)`) || fallback
    );

    const glassOpacity = probe.readVariable('--oc-glass-popover-opacity') || '78%';
    const blur = probe.readVariable('--oc-glass-blur') || '26px';
    const brightness = probe.readVariable('--oc-glass-brightness') || '0.56';
    const saturation = probe.readVariable('--oc-glass-saturation') || '1.65';

    return {
      glassSurface: opaqueGlass
        ? probe.read(glassColor) || FALLBACK_OPAQUE_SURFACE
        : probe.read(`color-mix(in srgb, ${glassColor} ${glassOpacity}, transparent)`) || FALLBACK.glassSurface,
      glassFilter: opaqueGlass ? 'none' : `blur(${blur}) brightness(${brightness}) saturate(${saturation})`,
      primary: read('--primary', FALLBACK.primary),
      primarySoft: mix('--primary', 16, FALLBACK.primarySoft),
      primaryContrast: read('--primary-foreground', FALLBACK.primaryContrast),
      border: read('--border', FALLBACK.border),
      text: probe.read('var(--surface-elevated-foreground, var(--foreground))') || FALLBACK.text,
      mutedText: probe.read('color-mix(in oklab, var(--surface-elevated-foreground) 25%, var(--surface-muted-foreground))')
        || read('--muted-foreground', FALLBACK.mutedText),
      danger: read('--status-error', FALLBACK.danger),
    };
  } catch {
    return FALLBACK;
  } finally {
    probe.dispose();
  }
};
