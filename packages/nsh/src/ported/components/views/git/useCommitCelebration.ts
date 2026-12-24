import { effect, signal, untracked } from "nsh";

import { copy as english } from "@/lib/easter-eggs/copy/en";
import type { EasterEggCopy, ToastLine } from "@/lib/easter-eggs/copy/types";
import type { Locale } from "@/lib/i18n/store";

import { locale, t } from "../../../../lib/i18n";
import { DateTimeFormat, formatNumberToLocaleString, PluralRules } from "../../../../lib/i18n/intl";
import { useFireworksCelebration } from "../../../../ui/fireworks/fireworks";
import type { CelebrationOptions, BurstOrigin } from "../../../../ui/fireworks/fireworks";
import { toast } from "../../../../ui/toast";

const LOADERS = {
  de: () => import("@/lib/easter-eggs/copy/de"),
  fr: () => import("@/lib/easter-eggs/copy/fr"),
  nl: () => import("@/lib/easter-eggs/copy/nl"),
  "zh-CN": () => import("@/lib/easter-eggs/copy/zh-CN"),
  "zh-TW": () => import("@/lib/easter-eggs/copy/zh-TW"),
  uk: () => import("@/lib/easter-eggs/copy/uk"),
  es: () => import("@/lib/easter-eggs/copy/es"),
  "pt-BR": () => import("@/lib/easter-eggs/copy/pt-BR"),
  ko: () => import("@/lib/easter-eggs/copy/ko"),
  pl: () => import("@/lib/easter-eggs/copy/pl"),
  ja: () => import("@/lib/easter-eggs/copy/ja"),
  tr: () => import("@/lib/easter-eggs/copy/tr"),
  ar: () => import("@/lib/easter-eggs/copy/ar"),
  he: () => import("@/lib/easter-eggs/copy/he"),
  it: () => import("@/lib/easter-eggs/copy/it"),
  gl: () => import("@/lib/easter-eggs/copy/gl"),
} satisfies Record<Exclude<Locale, "en">, () => Promise<{ copy: EasterEggCopy }>>;

const copies = new Map<string, EasterEggCopy>([["en", english]]);
const loading = new Set<string>();
const arrived = signal(0);

function requestCopy(language: string): void {
  if (copies.has(language) || loading.has(language)) return;
  const entry = Object.entries(LOADERS).find(([key]) => key === language);
  if (!entry) return;
  loading.add(language);
  void entry[1]().then(({ copy }) => {
    copies.set(language, copy);
    arrived.set(untracked(arrived) + 1);
  }, () => undefined).finally(() => loading.delete(language));
}

export function easterEggCopy(language: string): EasterEggCopy | null {
  arrived();
  return copies.get(language) ?? null;
}

export function requestEasterEggCopy(language: string): void {
  requestCopy(language);
}

type Summary = { insertions: number; deletions: number };
type Options = { origin?: BurstOrigin | null; named?: (message: string) => string };
type Host = {
  now?: () => Date;
  seed?: () => number;
  triggerFireworks?: (options?: CelebrationOptions) => void;
};

const unchanged = (message: string) => message;
const seed = () => Math.floor(Math.random() * 1000);
const pick = <T,>(items: readonly T[], index: number): T | null => items[Math.abs(Math.trunc(index)) % items.length] ?? null;

function commitLine(copy: EasterEggCopy, summary: Summary, language: string, index: number): ToastLine | null {
  const count = summary.deletions - summary.insertions;
  if (count < 10) return null;
  const line = pick(copy.netDeletionCommit, index);
  if (!line) return null;
  const template = line.title[new PluralRules(language).select(count)] ?? line.title.other;
  return { title: template.replace("{count}", formatNumberToLocaleString(count, language)), description: line.description };
}

function pushLine(copy: EasterEggCopy, date: Date, language: string, index: number): ToastLine | null {
  if (date.getHours() < 5) {
    const line = pick(copy.push.smallHours, index);
    if (!line) return null;
    const time = new DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }).format(date);
    return { ...line, title: line.title.replace("{time}", () => time) };
  }
  return date.getDay() === 5 && date.getHours() >= 18 ? pick(copy.push.fridayEvening, index) : null;
}

export function useCommitCelebration(host: Host = {}) {
  const fireworks = useFireworksCelebration();
  const trigger = host.triggerFireworks ?? fireworks.triggerFireworks;
  const nextSeed = host.seed ?? seed;
  effect(() => { requestCopy(locale()); });

  return {
    committed: (summary: Summary, { pushAfter, origin, named = unchanged }: Options & { pushAfter?: boolean }): boolean => {
      const language = locale();
      const copy = copies.get(language);
      const line = copy ? commitLine(copy, summary, language, nextSeed()) : null;
      if (line) toast.success(named(line.title), { description: line.description });
      else toast.success(named(t("gitView.toast.commitCreated")));
      if (line && !pushAfter) trigger({ kind: "deletion", origin });
      return line !== null;
    },
    pushed: ({ deletion, origin, named = unchanged }: Options & { deletion: boolean }): void => {
      const language = locale();
      const copy = copies.get(language);
      const line = copy ? pushLine(copy, host.now?.() ?? new Date(), language, nextSeed()) : null;
      if (line) toast.success(named(line.title), { description: line.description });
      else toast.success(named(t("gitView.publish.succeeded")));
      trigger({ kind: deletion ? "deletion" : "push", origin });
    },
  };
}
