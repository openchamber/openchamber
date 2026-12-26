import { signal } from "nsh";

export type TailwindTheme = { rem: number; pxText: number; pxLeading: Record<string, number>; radius: Record<string, number>; fontWeight: { normal: number } };

const size = signal(16);

export const currentTheme = signal<TailwindTheme | null>(null);

export const setRootSize = (points: number): void => { size.set(points); };
export const rem = (count: number): number => count * size();
