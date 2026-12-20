const OPENCODE_DIRECTORY_HEADER = "x-opencode-directory"

// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/core/src OpenCode treats slash-prefixed Windows UNC paths as POSIX paths; backslashes preserve the share.
export const toOpenCodeDirectory = (directory: string): string =>
  /^\/\/[^/]/.test(directory) ? directory.replace(/\//g, "\\") : directory

export function directoryHeaders(directory?: string | null): Record<string, string> | undefined {
  if (directory === null) return { 'x-openchamber-settings-global': '1' };
  return directory ? { [OPENCODE_DIRECTORY_HEADER]: encodeURIComponent(toOpenCodeDirectory(directory)) } : undefined;
}
