const SYSTEM = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
export const MONOSPACE = 'ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,"Liberation Mono","Courier New",monospace';
const KEYWORD = /^(system-ui|serif|sans-serif|monospace|ui-[a-z-]+|-apple-system|BlinkMacSystemFont)$/;

export function fontList(token: string | null | undefined, rest = SYSTEM): string {
  const names = (token ?? "").match(/"[^"]*"|'[^']*'|[^,"']+/g) ?? [];
  const families = names.map((name) => name.trim()).filter(Boolean);
  return [...families.map((name) => /^["']/.test(name) || KEYWORD.test(name) ? name : `"${name}"`), rest].join(",");
}
