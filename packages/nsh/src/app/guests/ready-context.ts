import type { HostDevice, HostReadyContext } from "@openchamber/sdk";

import { getReadableThemeColors } from "@/lib/theme/readableColors";
import type { Theme } from "@/types/theme";

const HOST_FONT = '"SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const HOST_MONO = 'ui-monospace, "SFMono-Regular", "Menlo", "Cascadia Mono", "Segoe UI Mono", monospace';
const HOST_FONT_SIZE = "14px";
const HOST_RADIUS = "0.5625rem";
const NO_INSETS: HostDevice["insets"] = { top: 0, right: 0, bottom: 0, left: 0 };

export const guestHostDevice = (mobile: boolean, tablet: boolean): HostDevice => ({
  formFactor: mobile ? (tablet ? "tablet" : "phone") : "desktop",
  pointer: mobile ? "coarse" : "fine",
  insets: NO_INSETS,
  keyboard: 0,
});

export const guestHostFeatures = (frame: { deviceStorage: boolean; statusControls: boolean; pageDirtyGuard: boolean; headless: boolean }): NonNullable<HostReadyContext["features"]> => {
  const features: NonNullable<HostReadyContext["features"]> = {
    openSessionAnchor: true, serviceBytes: true, urlSchemes: true, sessionLinks: true, notify: true, opencodePluginOptions: true,
  };
  if (frame.deviceStorage) features.deviceStorage = true;
  if (frame.statusControls) features.statusControls = true;
  if (frame.pageDirtyGuard) features.pageDirtyGuard = true;
  if (!frame.headless) features.lateGenerateResults = true;
  return features;
};

export const guestHostTheme = (theme: Theme, page: { background: string; mutedSurface: string }): HostReadyContext["theme"] => {
  const readable = getReadableThemeColors(theme);
  const colors = theme.colors;
  return {
    mode: theme.metadata.variant === "dark" ? "dark" : "light",
    tokens: {
      background: page.background,
      elevated: colors.surface.elevated,
      foreground: colors.surface.foreground,
      muted: colors.surface.mutedForeground,
      subtle: colors.surface.subtle,
      border: colors.interactive.border,
      hover: colors.interactive.hover,
      selection: colors.interactive.selection,
      focus: colors.interactive.focusRing,
      primary: colors.primary.base,
      mutedSurface: page.mutedSurface,
      elevatedForeground: colors.surface.elevatedForeground,
      active: colors.interactive.active,
      selectionForeground: readable.selectionForeground,
      primaryForeground: colors.primary.foreground ?? "#ffffff",
      primaryText: readable.tinted.primary,
      successText: readable.tinted.success,
      warningText: readable.tinted.warning,
      errorText: readable.tinted.error,
      infoText: readable.tinted.info,
      success: colors.status.success,
      warning: colors.status.warning,
      error: colors.status.error,
      info: colors.status.info,
      font: HOST_FONT,
      fontSize: HOST_FONT_SIZE,
      mono: HOST_MONO,
      radius: HOST_RADIUS,
      syntaxKeyword: colors.syntax.base.keyword,
      syntaxString: colors.syntax.base.string,
      syntaxNumber: colors.syntax.base.number,
      syntaxFunction: colors.syntax.base.function,
      syntaxType: colors.syntax.base.type,
      syntaxComment: colors.syntax.base.comment,
      syntaxVariable: colors.syntax.base.variable,
      syntaxOperator: colors.syntax.base.operator,
    },
  };
};
