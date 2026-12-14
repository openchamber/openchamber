import { effect } from "nsh";

import type { EasterEggCopy } from "@/lib/easter-eggs/copy/types";

import { locale } from "../../../../lib/i18n";
import { easterEggCopy, requestEasterEggCopy } from "./useCommitCelebration";

type Occasion = "halloween" | "newYearsEve" | "newYearsDay";

type Host = {
  now?: () => Date;
  seed?: () => number;
};

const occasionOf = (date: Date): Occasion | null => {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 9 && day === 31) return "halloween";
  if (month === 11 && day === 31) return "newYearsEve";
  if (month === 0 && day === 1) return "newYearsDay";
  return null;
};

const pick = (lines: readonly string[], index: number): string | null => {
  if (lines.length === 0) return null;
  return lines[Math.abs(Math.trunc(index)) % lines.length] ?? null;
};

const gitCleanLine = (copy: EasterEggCopy, date: Date, seed: number): string | null => {
  const occasion = occasionOf(date);
  const lines = occasion && copy.gitClean[occasion].length > 0 ? copy.gitClean[occasion] : copy.gitClean.everyday;
  return pick(lines, seed);
};

export function useGitCleanLine(fallback: string, host: Host = {}): () => string {
  const at = host.now?.() ?? new Date();
  const index = host.seed?.() ?? Math.floor(Math.random() * 1000);
  effect(() => requestEasterEggCopy(locale()));
  return () => {
    const copy = easterEggCopy(locale());
    return (copy ? gitCleanLine(copy, at, index) : null) ?? fallback;
  };
}
