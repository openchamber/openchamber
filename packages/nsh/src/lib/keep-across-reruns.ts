import { cleanup } from "nsh";

export function keepAcrossReruns<T>(create: () => T): (key: string) => T {
  const kept = new Map<string, { value: T; users: number }>();
  return (key) => {
    const entry = kept.get(key) ?? { value: create(), users: 0 };
    kept.set(key, entry);
    entry.users += 1;
    cleanup(() => {
      entry.users -= 1;
      setTimeout(() => {
        if (entry.users === 0 && kept.get(key) === entry) kept.delete(key);
      }, 0);
    });
    return entry.value;
  };
}
