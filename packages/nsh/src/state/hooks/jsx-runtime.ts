import { ELEMENT, FRAGMENT, type Element, type ElementType } from "./fiber";
import type { ElementConfig } from "./react";

export const Fragment = FRAGMENT;

export function jsx(type: ElementType, config: ElementConfig, maybeKey?: ElementConfig["key"]): Element {
  const own: ElementConfig = Object.fromEntries(Object.entries(config));
  const { key: _key, ref, ...props } = own;
  const rawKey = maybeKey === undefined && "key" in config ? config.key : maybeKey;
  const key = rawKey === undefined ? null : String(rawKey);
  return { $$typeof: ELEMENT, type, key, ref: Object.hasOwn(own, "ref") ? ref : null, props };
}

export const jsxs = jsx;
export const jsxDEV = jsx;
