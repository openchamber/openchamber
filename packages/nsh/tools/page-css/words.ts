import { groupsOf, splitVariants } from "../../src/web/page/classes.ts";

export type ClassText = { text: string; at: number; named: boolean };

const HOLE = "\0";
const REGEX_MAY_FOLLOW = /(^|[(,=:[!&|?{;>]|\breturn)\s*$/;

export function textsOf(source: string): ClassText[] {
  const found: ClassText[] = [];
  const add = (text: string, from: number, named: boolean) => {
    if (text.trim()) found.push({ text, at: from, named: named && !/[!=]==?\s*$/.test(source.slice(Math.max(0, from - 5), from)) });
  };
  const template = (from: number, named: boolean): number => {
    let text = "";
    let at = from + 1;
    while (at < source.length && source[at] !== "`") {
      if (source.startsWith("${", at)) {
        at = code(at + 2, named);
        text += HOLE;
      } else {
        if (source[at] === "\\") text += source[at++];
        text += source[at++] ?? "";
      }
    }
    add(text, from, named);
    return at + 1;
  };
  const code = (from: number, outer: boolean): number => {
    const open: boolean[] = [outer];
    let at = from;
    while (at < source.length) {
      const char = source[at]!;
      const named = open[open.length - 1]!;
      const before = source.slice(Math.max(0, at - 30), at);
      if (char === '"') {
        const string = /^"((?:[^"\\\n]|\\.)*)"/.exec(source.slice(at, at + 4000));
        if (string) add(string[1]!, at, named || /\w*[cC]lass(Name)?=$/.test(before));
        at += string ? string[0].length : 1;
      } else if (char === "`") at = template(at, named);
      else if (source.startsWith("//", at) && !/:$/.test(before)) at = Math.max(at, source.indexOf("\n", at) < 0 ? source.length : source.indexOf("\n", at));
      else if (source.startsWith("/*", at)) at = source.indexOf("*/", at) + 2;
      else if (char === "/" && REGEX_MAY_FOLLOW.test(before)) at += /^\/(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\//.exec(source.slice(at, at + 2000))?.[0].length ?? 1;
      else {
        if (char === "{") open.push(named || /\w*[cC]lass(Name)?=$/.test(before));
        else if (char === "(") open.push(/\bcx$/.test(before) || (named && !/[\w)\]]$/.test(before)));
        else if (char === "[") open.push(named && !/[\w)\]]$/.test(before));
        else if (char === "}" || char === ")" || char === "]") {
          open.pop();
          if (open.length === 0) return at + 1;
        }
        at++;
      }
    }
    return at;
  };
  let at = 0;
  while (at < source.length) at = code(at, false);
  return found;
}

export const wordsOf = (text: string): string[] => text.split(/\s+/).filter((word) => word && !word.includes(HOLE));

export const holesOf = ({ text, named }: ClassText): string[] => text.split(/\s+/).filter((word) => {
  if (!word.includes(HOLE)) return false;
  const utility = splitVariants(word).at(-1)!;
  if (/^-?[a-z-]+-\[[^\]]*\0[^\]]*\]$/.test(utility)) return named || groupsOf(utility) !== undefined;
  return named && /^(bg|text)-\0\/[\d.]+$/.test(utility);
});
