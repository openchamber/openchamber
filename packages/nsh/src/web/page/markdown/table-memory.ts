export type KnownTable = { natural: number[]; available: number };

const MOST_KNOWN = 200;

export type TableMemory = {
  fonts(): number;
  fontsLoaded(): void;
  find(name: string): KnownTable | undefined;
  remember(name: string, table: KnownTable, readWith: number): void;
};

export function createTableMemory(): TableMemory {
  const known = new Map<string, KnownTable>();
  let fonts = 0;
  return {
    fonts: () => fonts,
    fontsLoaded() {
      fonts++;
      known.clear();
    },
    find: (name) => known.get(name),
    remember(name, table, readWith) {
      if (!name || readWith !== fonts || !(table.available > 0) || !table.natural.some((width) => width > 1)) return;
      known.delete(name);
      known.set(name, table);
      for (const oldest of known.keys()) {
        if (known.size <= MOST_KNOWN) break;
        known.delete(oldest);
      }
    },
  };
}
