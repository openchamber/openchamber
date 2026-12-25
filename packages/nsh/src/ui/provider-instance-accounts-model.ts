export type ConnectMethod = "device" | "pat";
export const aliasesText = (aliases: readonly string[] | undefined): string =>
  (aliases ?? []).map((alias) => alias.replace(/^https:\/\//, "")).join(", ");

export const parseAliasesText = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);

export const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);
