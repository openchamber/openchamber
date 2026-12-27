export type ClassValue = string | number | null | undefined | false | readonly ClassValue[] | { readonly [name: string]: boolean | null | undefined };

function collect(value: ClassValue, out: string[]): void {
  if (value === null || value === undefined || value === false || value === "") return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, out);
    return;
  }
  if (value === String(value) || value === Number(value)) {
    out.push(String(value));
    return;
  }
  for (const [name, on] of Object.entries(value)) if (on) out.push(name);
}

export function cx(...values: ClassValue[]): string {
  const out: string[] = [];
  for (const value of values) collect(value, out);
  return out.join(" ");
}

const tokenName = (color: string | null | undefined) => /^var\(--([\w-]+)\)$/.exec(color ?? "")?.[1];

export function tokenTextClass(color: string | null | undefined): string | undefined {
  const name = tokenName(color);
  return name && `text-${name}`;
}

export function tokenFillClass(color: string | null | undefined): string | undefined {
  const name = tokenName(color);
  return name && `bg-${name}`;
}

export function customColor(color: string | null | undefined): string | undefined {
  return color && !tokenName(color) ? color : undefined;
}

export const INTERFACE_FONT_CLASS = 'font-[family-name:-apple-system,BlinkMacSystemFont,"Segoe_UI",system-ui,sans-serif]';
