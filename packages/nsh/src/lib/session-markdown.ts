import type { ChildSessionExport, SessionMessageRecord } from "@/lib/exportSession";
import { readContextPart } from "@/lib/messages/contextParts";
import { formatContextMessage, formatMessageText } from "@/lib/messages/messageMarkdown";
import { hasParts } from "@/lib/opencode/model";

import { currentIntlLocale } from "./i18n";
import { dateToLocaleString } from "./i18n/intl";

function formatTimestamp(timestamp: number | undefined): string {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return "";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const month = dateToLocaleString(date, currentIntlLocale(), { month: "short" });
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${month} ${date.getDate()}, ${date.getFullYear()}, ${hours}:${minutes}`;
}

function formatAssistantModel({ info }: SessionMessageRecord): string {
  if (info.role !== "assistant") return "";
  const provider = info.providerID.trim();
  const modelId = info.modelID.trim();
  const model = provider && modelId ? `${provider}/${modelId}` : modelId || provider;
  const variant = info.variant?.trim();
  if (!model || !variant || ["default", "none"].includes(variant.toLowerCase())) return model;
  return `${model}, thinking: ${variant}`;
}

function formatMessageHeader(record: SessionMessageRecord): string {
  const label = record.info.role === "user" ? "User" : record.info.role === "synthetic" ? "Context" : "Assistant";
  const timestamp = formatTimestamp(record.info.time?.created);
  const model = formatAssistantModel(record);
  const details = timestamp && model ? `${timestamp} (${model})` : timestamp || model;
  return details ? `**${label}**\n\n*${details}*` : `**${label}**`;
}

function formatMessage(record: SessionMessageRecord): string {
  const { info, parts } = record;
  const text = info.role === "synthetic" && readContextPart(info)
    ? formatContextMessage(info).trim()
    : hasParts(info) ? formatMessageText(parts, { user: info.role === "user" }) : "";
  return text ? `${formatMessageHeader(record)}\n\n${text}` : "";
}

const separator = "\n\n---\n\n";

function formatRecords(records: SessionMessageRecord[]): string {
  return records.map(formatMessage).filter(Boolean).join(separator);
}

function formatChild(child: ChildSessionExport, depth: number): string {
  const heading = "#".repeat(Math.min(depth + 1, 6));
  const agent = child.agent ? ` — ${child.agent}` : "";
  const header = `${heading} Sub-agent: ${child.title}${agent}${separator}`;
  return [header + formatRecords(child.records), ...child.children.map((entry) => formatChild(entry, depth + 1))].join(separator);
}

export function formatSessionAsMarkdown(
  records: SessionMessageRecord[],
  sessionTitle?: string | null,
  children?: ChildSessionExport[],
): string {
  const title = sessionTitle?.trim() || "Session";
  const date = new Date().toISOString().split("T")[0];
  const markdown = `# ${title}\n\n*Exported on ${date}*${separator}${formatRecords(records)}`;
  return children?.length ? markdown + separator + children.map((child) => formatChild(child, 1)).join(separator) : markdown;
}

export function buildExportFilename(sessionTitle?: string | null): string {
  const base = sessionTitle?.trim() || "session";
  const safe = base
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const date = new Date().toISOString().split("T")[0];
  return `${safe || "session"}-${date}.md`;
}
