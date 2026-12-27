import type { InterfaceSizes } from "../../ui/root-size";

const SIZES = /@media[^{]*|([\d.]+)rem\b|(font-size|line-height|--tw-leading):([\d.]+)px|font-weight:400\b/g;

export function sized(css: string, theme: InterfaceSizes | null): string {
  if (!theme) return css;
  return css.replace(SIZES, (found, rem?: string, name?: string, px?: string) => {
    if (rem) return `${Number(rem) * theme.rem}px`;
    if (px) return `${name}:${(name === "font-size" ? undefined : theme.pxLeading[px]) ?? Number(px) * theme.pxText}px`;
    return found.startsWith("@") ? found : `font-weight:${theme.fontWeight.normal}`;
  });
}
