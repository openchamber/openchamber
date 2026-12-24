import { signal } from "nsh";

const size = signal(16);

export const setRootSize = (points: number): void => { size.set(points); };
export const rem = (count: number): number => count * size();
