export type HostAttribute = { readonly name: string; readonly value: string };

export function namedNodeMap(attributes: Iterable<HostAttribute>): NamedNodeMap {
  const list = [...attributes].map(({ name, value }) => Object.freeze({ name, value, localName: name }));
  return Object.assign(list, {
    item: (index: number) => list[index] ?? null,
    getNamedItem: (name: string) => list.find((attribute) => attribute.name === name) ?? list.find((attribute) => attribute.name === name.toLowerCase()) ?? null,
  });
}

declare global {
  interface Attr {
    readonly name: string;
    readonly value: string;
    readonly localName: string;
  }

  interface NamedNodeMap extends Iterable<Attr> {
    readonly length: number;
    readonly [index: number]: Attr;
    item(index: number): Attr | null;
    getNamedItem(name: string): Attr | null;
  }
}
