import { isAppUrlScheme } from '@openchamber/sdk';

const EDITOR_BLOCKED_APP_LINK_SCHEMES: ReadonlySet<string> = new Set(['command', 'vscode', 'vscode-insiders']);

export type AppLinkSchemeContext = {
  editorUriScheme?: string;
};

export const isAppLinkScheme = (scheme: string, context: AppLinkSchemeContext = {}): boolean => {
  const normalized = scheme.toLowerCase();
  if (!isAppUrlScheme(normalized)) return false;
  if (context.editorUriScheme !== undefined) {
    if (EDITOR_BLOCKED_APP_LINK_SCHEMES.has(normalized) || normalized.startsWith('vscode-')) return false;
    if (normalized === context.editorUriScheme.toLowerCase()) return false;
  }
  return true;
};
