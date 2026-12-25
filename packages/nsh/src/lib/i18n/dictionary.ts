import type { I18nDictionary } from "@/lib/i18n/store";

export function dictionaryOnUse(keys: () => string[], read: (key: string) => string | null): I18nDictionary {
  const texts = new Map<string, string | undefined>();
  const text = (key: string | symbol): string | undefined => {
    const name = String(key);
    if (name !== key) return undefined;
    if (!texts.has(name)) texts.set(name, read(name) ?? undefined);
    return texts.get(name);
  };
  const traps: ProxyHandler<I18nDictionary> = {
    get: (_target, key) => text(key),
    has: (_target, key) => text(key) !== undefined,
    ownKeys: () => keys(),
    getOwnPropertyDescriptor: (_target, key) => {
      const value = text(key);
      return value === undefined ? undefined : { value, enumerable: true, configurable: true };
    },
  };
  return new Proxy(Object.create(null), traps);
}
