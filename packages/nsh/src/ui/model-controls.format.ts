import type { Agent } from "@/lib/opencode/model";

import { currentIntlLocale } from "../lib/i18n";
import { DateTimeFormat, NumberFormat } from "../lib/i18n/intl";

const formatUsdCurrency = (value: number) => new NumberFormat(currentIntlLocale(), {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
  minimumFractionDigits: 2,
}).format(value);

const formatCompactNumber = (value: number) => new NumberFormat(currentIntlLocale(), {
  notation: "compact",
  compactDisplay: "short",
  maximumFractionDigits: 1,
  minimumFractionDigits: 0,
}).format(value);

const formatKnowledgeDate = (value: Date) =>
  new DateTimeFormat(currentIntlLocale(), { month: "short", year: "numeric", timeZone: "UTC" }).format(value);

const formatReleaseDate = (value: Date, timeZone?: string) =>
  new DateTimeFormat(currentIntlLocale(), { month: "short", day: "numeric", year: "numeric", timeZone }).format(value);

export const formatTokens = (value?: number | null) => {
  if (value === undefined || value === null || Number.isNaN(value)) return "—";
  if (value === 0) return "0";
  const formatted = formatCompactNumber(value);
  return formatted.endsWith(".0") ? formatted.slice(0, -2) : formatted;
};

export const formatCost = (value?: number | null) => {
  if (value === undefined || value === null || !Number.isFinite(value)) return "—";
  return formatUsdCurrency(value);
};

export const formatKnowledge = (knowledge?: string) => {
  if (!knowledge) return "—";
  const match = /^(\d{4})-(\d{2})$/.exec(knowledge);
  if (match) {
    const knowledgeDate = new Date(Date.UTC(Number.parseInt(match[1], 10), Number.parseInt(match[2], 10) - 1, 1));
    if (!Number.isNaN(knowledgeDate.getTime())) return formatKnowledgeDate(knowledgeDate);
  }
  return knowledge;
};

export const formatDate = (value?: string) => {
  if (!value) return "—";
  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return value;
  return formatReleaseDate(parsedDate, /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : undefined);
};

export const agentSampling = (agent: Agent, key: "temperature" | "topP"): number | undefined => {
  const value = agent.request?.body?.[key];
  return Number.isFinite(value) ? Number(value) : undefined;
};
