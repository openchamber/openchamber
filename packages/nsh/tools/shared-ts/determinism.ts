import { propertyOf } from "./kinds";
import { fnv1a } from "./serialize";

let seed = 1;
function nextRandom(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randomUUID(): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(nextRandom() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const text = hex.join("");
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}
Math.random = nextRandom;
const cryptoObject = propertyOf(globalThis, "crypto");
if (cryptoObject) {
  try {
    Object.defineProperty(cryptoObject, "randomUUID", { configurable: true, writable: true, value: randomUUID });
  } catch {}
}
export function reseed(name: string) {
  seed = Number.parseInt(fnv1a(name), 16) | 0;
}
