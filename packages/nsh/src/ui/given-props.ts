export function givenProps<T extends object>(read: { [Name in keyof T]: () => T[Name] }): Partial<T> {
  const readers = new Map<string | symbol, () => T[keyof T]>(Object.entries<() => T[keyof T]>(read));
  const given = new Set<string | symbol>();
  const isGiven = (name: string | symbol) => {
    if (!given.has(name) && readers.get(name)?.() !== undefined) given.add(name);
    return given.has(name);
  };
  return new Proxy<Partial<T>>({}, {
    get: (_, name) => readers.get(name)?.(),
    has: (_, name) => isGiven(name),
    ownKeys: () => [...readers.keys()].filter(isGiven),
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
}
