import { ELEMENT, FRAGMENT, type Element, type Props } from "./fiber";

export const Fragment = FRAGMENT;

export function jsx(type: unknown, config: Record<string, unknown>, maybeKey?: unknown): Element {
  const props: Props = {};
  let ref: unknown = null;
  for (const [name, value] of Object.entries(config)) {
    if (name === "ref") ref = value;
    else if (name !== "key") props[name] = value;
  }
  const key = maybeKey !== undefined ? String(maybeKey) : "key" in config && config.key !== undefined ? String(config.key) : null;
  return { $$typeof: ELEMENT, type, key, ref, props };
}

export const jsxs = jsx;
export const jsxDEV = jsx;
