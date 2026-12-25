import { trimTrailingSeparators } from "@/components/session/directoryExplorerStart";

export const normalizeSeparators = (value: string): string => value.replace(/\\/g, "/");
export const hasTrailingPathSeparator = (value: string): boolean => value.endsWith("/");
export const ensureBrowseDirectoryPath = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || hasTrailingPathSeparator(trimmed)) return trimmed;
  return `${trimmed}/`;
};
export const getBrowseDirectoryPath = (value: string): string => {
  if (hasTrailingPathSeparator(value)) return value;
  const lastSeparator = value.lastIndexOf("/");
  if (lastSeparator < 0) return value;
  return value.slice(0, lastSeparator + 1);
};
export const getBrowseLeafPathSegment = (value: string): string => value.slice(value.lastIndexOf("/") + 1);
export const lastPathSegment = (value: string): string => {
  const trimmed = trimTrailingSeparators(value);
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || trimmed;
};
export const appendBrowsePathSegment = (currentPath: string, segment: string): string => `${getBrowseDirectoryPath(currentPath)}${segment}/`;
export const normalizeDirectoryPath = (path: string | null | undefined): string | null => {
  if (!path) return null;
  const normalized = trimTrailingSeparators(normalizeSeparators(path.trim()));
  if (!normalized) return null;
  return normalized.toLowerCase();
};
export const displayPathToAbsolutePath = (value: string, homeDirectory: string): string => {
  const trimmed = value.trim();
  if (trimmed === "~") return homeDirectory;
  if (trimmed.startsWith("~/")) {
    const rest = trimmed.slice(1);
    return rest.startsWith("//") ? rest.slice(1) : `${homeDirectory}${rest}`;
  }
  return trimmed;
};
export const cloneDirectoryName = (remoteUrl: string): string => {
  const withoutQuery = remoteUrl.trim().split(/[?#]/, 1)[0] ?? "";
  const name = withoutQuery.match(/([^/:]+?)(?:\.git)?\/?$/)?.[1]?.trim() ?? "";
  return name === "." || name === ".." ? "" : name;
};
