import { Storage } from "nsh";

export const PROBE_KEY = "__probe__";

const calls: string[] = [];

export function probe(name: string) {
  return () => {
    calls.push(name);
    void Storage.setItem(PROBE_KEY, calls.join("\n"));
  };
}
