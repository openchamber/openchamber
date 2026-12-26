import { platform } from "nsh";
import { Catalogs } from "openchamber-native";

const held = new Map<string, ReadonlyMap<string, string>>();

export function holdTexts(source: string, catalog: string): void {
  const texts = JSON.parse(catalog);
  if (Object(texts) !== texts || Array.isArray(texts)) throw new Error(`the catalog ${source} holds no texts`);
  held.set(source, new Map(Object.entries<string>(texts)));
}

function heldTexts(source: string): ReadonlyMap<string, string> | undefined {
  if (source === "en" && !held.has(source)) holdTexts(source, Catalogs.english());
  return held.get(source);
}

const inPage = platform.os === "web";

export const Texts = {
  has: (source: string): boolean => (inPage ? held.has(source) : Catalogs.has(source)),
  keep: (source: string, catalog: string): void => (inPage ? holdTexts(source, catalog) : Catalogs.keep(source, catalog)),
  keys: (source: string): string[] => (inPage ? [...heldTexts(source)?.keys() ?? []].sort() : Catalogs.keys(source)),
  text: (source: string, key: string): string | null => (inPage ? heldTexts(source)?.get(key) ?? null : Catalogs.text(source, key)),
};
