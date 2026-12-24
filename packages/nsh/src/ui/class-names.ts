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

export function tokenTextClass(color: string | null | undefined): string | undefined {
  const name = /^var\(--([\w-]+)\)$/.exec(color ?? "")?.[1];
  return name ? `text-${name}` : undefined;
}

export function customColor(color: string | null | undefined): string | undefined {
  return color && !tokenTextClass(color) ? color : undefined;
}
