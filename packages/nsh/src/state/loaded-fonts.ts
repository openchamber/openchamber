import { signal, untracked } from "nsh";

const loaded = signal(0);

export const loadedFonts = () => loaded();

export const fontLoaded = () => loaded.set(untracked(loaded) + 1);
