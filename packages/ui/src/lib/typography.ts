export const SEMANTIC_TYPOGRAPHY = {
  markdown: '0.875rem',
  code: '0.75rem',
  uiHeader: '0.875rem',
  uiLabel: '0.84375rem',
  meta: '0.78125rem',
  micro: '0.75rem',
  settingsPageTitle: '1.0625rem',
} as const;

export const VSCODE_TYPOGRAPHY = {
  markdown: '0.8438rem',
  code: '0.8125rem',
  uiHeader: '0.8438rem',
  uiLabel: '0.7813rem',
  meta: '0.7813rem',
  micro: '0.75rem',
  settingsPageTitle: '1rem',
} as const;

export type SemanticTypographyKey = keyof typeof SEMANTIC_TYPOGRAPHY;

export function getTypographyVariable(key: SemanticTypographyKey): string {
  return `--text-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}`;
}

export const DEFAULT_CHAT_LINE_HEIGHT = 100;
export const MIN_CHAT_LINE_HEIGHT = 75;
export const MAX_CHAT_LINE_HEIGHT = 150;

export function clampChatLineHeight(percent: number): number {
  return Math.max(MIN_CHAT_LINE_HEIGHT, Math.min(MAX_CHAT_LINE_HEIGHT, Math.round(percent)));
}

export function getChatLineHeightStyle(percent: number): Record<string, string> | undefined {
  const clamped = clampChatLineHeight(percent);
  if (clamped === DEFAULT_CHAT_LINE_HEIGHT) return undefined;
  return { '--chat-line-height-scale': String(clamped / 100) };
}

export function getScaledTypographyStyle(
  percent: number,
  base: Record<SemanticTypographyKey, string> = SEMANTIC_TYPOGRAPHY,
): Record<string, string> | undefined {
  if (percent === 100) return undefined;
  const scale = percent / 100;
  // SAFETY: base is typed by SemanticTypographyKey, so its own keys are those keys.
  const entries = Object.entries(base) as Array<[SemanticTypographyKey, string]>;
  return Object.fromEntries(entries.map(([key, size]) => [getTypographyVariable(key), `calc(${size} * ${scale})`]));
}

export const typography = {
  tool: {

    collapsed: {
      fontSize: 'var(--text-code)',
      lineHeight: 'var(--code-block-line-height)',
      letterSpacing: 'var(--code-block-letter-spacing)',
      fontWeight: 'var(--code-block-font-weight)',
    },

    popup: {
      fontSize: 'var(--text-code)',
      lineHeight: 'var(--code-block-line-height)',
      letterSpacing: 'var(--code-block-letter-spacing)',
      fontWeight: 'var(--code-block-font-weight)',
    },

  },
};

export const toolDisplayStyles = {

  padding: {
    collapsed: '0.375rem',
    popup: '0.75rem',
    popupContainer: '1rem',
  },

  getCollapsedStyles: () => ({
    ...typography.tool.collapsed,
    background: 'transparent',
    backgroundColor: 'transparent',
    margin: 0,
    padding: toolDisplayStyles.padding.collapsed,
    borderRadius: 0,
  }),

  getPopupStyles: () => ({
    ...typography.tool.popup,
    background: 'transparent',
    backgroundColor: 'transparent',
    margin: 0,
    padding: toolDisplayStyles.padding.popup,
    borderRadius: '0.75rem',
  }),

  getPopupContainerStyles: () => ({
    ...typography.tool.popup,
    background: 'transparent',
    backgroundColor: 'transparent',
    margin: 0,
    padding: toolDisplayStyles.padding.popupContainer,
    borderRadius: '0.5rem',
    overflowX: 'auto' as const,
  }),
};
