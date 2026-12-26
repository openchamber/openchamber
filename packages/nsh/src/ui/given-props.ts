import { inPage } from "../web/page/seam";

export function givenProps<T extends object>(props: T): Partial<T> {
  if (inPage()) return props;
  const names = Object.keys(props);
  const isName = (name: string | symbol): name is Extract<keyof T, string> => name in props;
  const read = (name: string | symbol) => isName(name) ? props[name] : undefined;
  const given = new Set<string | symbol>();
  const isGiven = (name: string | symbol) => {
    if (!given.has(name) && read(name) !== undefined) given.add(name);
    return given.has(name);
  };
  return new Proxy<Partial<T>>({}, {
    get: (_, name) => read(name),
    has: (_, name) => isGiven(name),
    ownKeys: () => names.filter(isGiven),
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
}
