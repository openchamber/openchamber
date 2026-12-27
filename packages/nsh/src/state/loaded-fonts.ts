import { signal, untracked } from "nsh";

import type { AppFontSource, RegisteredFamilies } from "./theme-fonts";

const loaded = signal(0);

export const loadedFonts = () => loaded();

const families = signal<RegisteredFamilies>(new Map());

export const registeredFamilies = () => families();

export function fontLoaded(source: AppFontSource, family: string): void {
  if (untracked(families).get(source.family) !== family) families.update((names) => new Map(names).set(source.family, family));
  loaded.set(untracked(loaded) + 1);
}

export const withRegisteredFamilies = (sources: readonly AppFontSource[]): AppFontSource[] =>
  sources.map(({ family, url }) => ({ family: untracked(families).get(family) ?? family, url }));
