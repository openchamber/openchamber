import type { Rounded } from "./decimal";

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

type Operands = { n: number; i: number; v: number; f: number; t: number; e: number };

type Rule = (operands: Operands) => PluralCategory;

const inRange = (value: number, from: number, to: number) => Number.isInteger(value) && value >= from && value <= to;

const millionsMany = ({ e, i, v }: Operands) => (e === 0 && i !== 0 && i % 1000000 === 0 && v === 0) || !inRange(e, 0, 5);

const oneOrOther: Rule = ({ i, v }) => (i === 1 && v === 0 ? "one" : "other");

const RULES = new Map<string, Rule>([
  ["en", oneOrOther],
  ["de", oneOrOther],
  ["nl", oneOrOther],
  ["gl", oneOrOther],
  ["it", (o) => (o.i === 1 && o.v === 0 ? "one" : millionsMany(o) ? "many" : "other")],
  ["es", (o) => (o.n === 1 ? "one" : millionsMany(o) ? "many" : "other")],
  ["pt", (o) => (inRange(o.i, 0, 1) ? "one" : millionsMany(o) ? "many" : "other")],
  ["fr", (o) => (inRange(o.i, 0, 1) ? "one" : millionsMany(o) ? "many" : "other")],
  ["tr", ({ n }) => (n === 1 ? "one" : "other")],
  ["uk", ({ i, v }) => {
    if (v !== 0) return "other";
    if (i % 10 === 1 && i % 100 !== 11) return "one";
    if (inRange(i % 10, 2, 4) && !inRange(i % 100, 12, 14)) return "few";
    return "many";
  }],
  ["pl", ({ i, v }) => {
    if (v !== 0) return "other";
    if (i === 1) return "one";
    if (inRange(i % 10, 2, 4) && !inRange(i % 100, 12, 14)) return "few";
    return "many";
  }],
  ["ar", ({ n }) => {
    if (n === 0) return "zero";
    if (n === 1) return "one";
    if (n === 2) return "two";
    if (inRange(n % 100, 3, 10)) return "few";
    if (inRange(n % 100, 11, 99)) return "many";
    return "other";
  }],
  ["he", ({ i, v }) => {
    if ((i === 1 && v === 0) || (i === 0 && v !== 0)) return "one";
    if (i === 2 && v === 0) return "two";
    return "other";
  }],
  ["ja", () => "other"],
  ["ko", () => "other"],
  ["zh", () => "other"],
]);

export const PLURAL_CATEGORIES = new Map<string, PluralCategory[]>([
  ["en", ["one", "other"]],
  ["de", ["one", "other"]],
  ["nl", ["one", "other"]],
  ["gl", ["one", "other"]],
  ["it", ["one", "many", "other"]],
  ["es", ["one", "many", "other"]],
  ["pt", ["one", "many", "other"]],
  ["fr", ["one", "many", "other"]],
  ["tr", ["one", "other"]],
  ["uk", ["one", "few", "many", "other"]],
  ["pl", ["one", "few", "many", "other"]],
  ["ar", ["zero", "one", "two", "few", "many", "other"]],
  ["he", ["one", "two", "other"]],
  ["ja", ["other"]],
  ["ko", ["other"]],
  ["zh", ["other"]],
]);

export function hasPluralRules(language: string): boolean {
  return RULES.has(language);
}

export function operands(rounded: Rounded, exponent = 0): Operands {
  const i = Number(rounded.integer);
  const f = rounded.fraction ? Number(rounded.fraction) : 0;
  const trimmed = rounded.fraction.replace(/0+$/, "");
  return {
    n: Number(rounded.fraction ? `${rounded.integer}.${rounded.fraction}` : rounded.integer),
    i,
    v: rounded.fraction.length,
    f,
    t: trimmed ? Number(trimmed) : 0,
    e: exponent,
  };
}

export function pluralCategory(language: string, rounded: Rounded, exponent = 0): PluralCategory {
  const rule = RULES.get(language) ?? oneOrOther;
  return rule(operands(rounded, exponent));
}
