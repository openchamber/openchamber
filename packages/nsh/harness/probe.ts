import { Storage } from "nsh";

export const PROBE_KEY = "__probe__";

const calls: string[] = [];

export function recordProbe(name: string) {
  calls.push(name);
  return Storage.setItem(PROBE_KEY, calls.join("\n"));
}

export function probe(name: string) {
  return () => {
    void recordProbe(name);
  };
}
