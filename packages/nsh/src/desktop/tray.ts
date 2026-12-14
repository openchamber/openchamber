import { Tray } from "nsh/desktop";
import type { MenuItem, TrayOptions } from "nsh/desktop";
import { z } from "zod";

import { PluralRules } from "../lib/i18n/intl";
import { MENU_LABELS } from "./menu-labels.generated";
import { normalizeMenuLocale } from "./menu";
import { TRAY_GLYPH_SVG, TRAY_LABELS, TRAY_STATUS_ICONS, type TrayLabelKey, type TrayStatus } from "./tray-assets.generated";

const MAX_SESSIONS = 8;
const MAX_APPROVALS = 10;

const text = z.string().catch("");
const count = z.number().refine(Number.isFinite).catch(0);

const sessionSchema = z.object({
  id: text,
  title: text,
  status: text,
  unseen: count,
  hasError: z.boolean().catch(false),
  directory: text,
  subtitle: text,
});

const approvalSchema = z.object({
  kind: text,
  id: text,
  sessionId: text,
  sessionTitle: text,
  label: text,
  directory: text,
  canSave: z.boolean().catch(false),
});

const usageSchema = z.object({
  mode: text,
  groups: z.array(z.object({
    provider: text,
    account: z.string().nullable().catch(null),
    status: z.string().nullable().catch(null),
    rows: z.array(z.object({ label: text, value: text })).catch([]),
  })).catch([]),
}).nullable().catch(null);

export const traySnapshotSchema = z.object({
  sessions: z.array(sessionSchema).catch([]),
  approvals: z.array(approvalSchema).catch([]),
  instanceName: text,
  usage: usageSchema,
});

export type TraySnapshot = z.infer<typeof traySnapshotSchema>;
type TraySession = TraySnapshot["sessions"][number];
type TrayApproval = TraySnapshot["approvals"][number];

export type TrayAction =
  | { type: "respond-permission"; sessionId: string; id: string; response: "once" | "always" | "reject" }
  | { type: "focus-session"; sessionId: string; directory: string }
  | { type: "new-session" }
  | { type: "new-mini-chat" }
  | { type: "show-main-window" }
  | { type: "hide-main-window" }
  | { type: "toggle-main-window" }
  | { type: "quit" };

type Counts = { busy: number; error: number; approvals: number; unseen: number };

const truncate = (value: string, max: number) => {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, Math.max(0, max - 1))}…`;
};

const isTrayLocale = (locale: string): locale is keyof typeof TRAY_LABELS => Object.hasOwn(TRAY_LABELS, locale);

function trayLabel(locale: string, key: TrayLabelKey, amount?: number): string {
  const language = normalizeMenuLocale(locale);
  const labels: Record<TrayLabelKey, string> = isTrayLocale(language) ? TRAY_LABELS[language] : TRAY_LABELS.en;
  return labels[key].replace("{count}", String(amount ?? ""));
}

function counted(sessions: readonly TraySession[], approvals: readonly TrayApproval[]): Counts {
  return {
    busy: sessions.filter((session) => session.status === "busy" || session.status === "retry").length,
    error: sessions.filter((session) => session.hasError).length,
    approvals: approvals.length,
    unseen: sessions.reduce((sum, session) => sum + session.unseen, 0),
  };
}

export function trayTooltip(counts: Counts, sessionCount: number, locale: string): string {
  const t = (key: TrayLabelKey, amount?: number) => trayLabel(locale, key, amount);
  if (sessionCount === 0) return t("tooltipNoSessions");
  const bits: string[] = [];
  if (counts.approvals > 0) bits.push(t("awaitingApproval", counts.approvals));
  if (counts.error > 0) bits.push(t("withErrors", counts.error));
  if (counts.busy > 0) bits.push(t("working", counts.busy));
  if (counts.unseen > 0) bits.push(t("unread", counts.unseen));
  const category = new PluralRules(normalizeMenuLocale(locale)).select(sessionCount);
  const sessionKey = category === "one" ? "sessionOne" : category === "few" ? "sessionFew" : "sessionMany";
  return `OpenChamber — ${t(sessionKey, sessionCount)} · ${bits.length ? bits.join(", ") : t("idle")}`;
}

function statusIcon(session: TraySession): TrayStatus {
  if (session.status === "busy") return "busy";
  if (session.status === "retry") return "retry";
  if (session.hasError) return "error";
  if (session.unseen > 0) return "unseen";
  return "blank";
}

export type TrayMenuPlatform = "macos" | "windows" | "linux";

export function trayMenu(snapshot: TraySnapshot, locale: string, platform: TrayMenuPlatform, onAction: (action: TrayAction) => void, miniChat = true): MenuItem[] {
  const t = (key: TrayLabelKey, amount?: number) => trayLabel(locale, key, amount);
  const menuText = MENU_LABELS[normalizeMenuLocale(locale)];
  const separator: MenuItem = { type: "separator" };
  const header = snapshot.instanceName.trim() || "OpenChamber";
  const items: MenuItem[] = [{ label: header, disabled: true }, separator];

  const approvalLabel = (approval: TrayApproval) => {
    const icon = approval.kind === "permission" ? "⛔" : "❓";
    const who = truncate(approval.sessionTitle || t("sessionFallback"), 24);
    const what = truncate(approval.label || t(approval.kind === "permission" ? "permissionRequest" : "question"), 34);
    return `${icon} ${who} — ${what}`;
  };
  const focus = (sessionId: string, directory: string) => () => onAction({ type: "focus-session", sessionId, directory });
  const approvalItem = (approval: TrayApproval): MenuItem => {
    if (approval.kind !== "permission") return { label: approvalLabel(approval), onSelect: focus(approval.sessionId, approval.directory) };
    const respond = (response: "once" | "always" | "reject") => () => onAction({ type: "respond-permission", sessionId: approval.sessionId, id: approval.id, response });
    return {
      label: approvalLabel(approval),
      submenu: [
        { label: t("allowOnce"), onSelect: respond("once") },
        approval.canSave && { label: t("allowAlways"), onSelect: respond("always") },
        separator,
        { label: t("deny"), onSelect: respond("reject") },
        separator,
        { label: t("openInApp"), onSelect: focus(approval.sessionId, approval.directory) },
      ],
    };
  };
  if (snapshot.approvals.length > 0) {
    items.push({ label: t("needsAttention"), disabled: true });
    items.push(...snapshot.approvals.slice(0, MAX_APPROVALS).map(approvalItem));
    const overflow = snapshot.approvals.slice(MAX_APPROVALS);
    if (overflow.length > 0) items.push({ label: t("more", overflow.length), submenu: overflow.map(approvalItem) });
    items.push(separator);
  }

  const sessionItem = (session: TraySession): MenuItem => ({
    label: truncate(session.title || t("untitledSession"), 40),
    icon: TRAY_STATUS_ICONS[statusIcon(session)],
    onSelect: focus(session.id, session.directory),
  });
  if (snapshot.sessions.length > 0) {
    items.push({ label: t("sessions"), disabled: true });
    items.push(...snapshot.sessions.slice(0, MAX_SESSIONS).map(sessionItem));
    const overflow = snapshot.sessions.slice(MAX_SESSIONS);
    if (overflow.length > 0) items.push({ label: t("more", overflow.length), submenu: overflow.map(sessionItem) });
  } else {
    items.push({ label: t("noActiveSessions"), disabled: true });
  }

  const groups = snapshot.usage?.groups ?? [];
  if (snapshot.usage && groups.length > 0) {
    const usage: MenuItem[] = [];
    groups.forEach((group, index) => {
      if (index > 0) usage.push(separator);
      const account = group.account ? ` · ${truncate(group.account, 40)}` : "";
      usage.push({ label: `${group.provider}${account}`, disabled: true });
      if (group.status) usage.push({ label: `    ${truncate(group.status, 40)}`, disabled: true });
      for (const row of group.rows) usage.push({ label: `    ${row.label}  —  ${row.value}`, disabled: true });
    });
    items.push(separator, { label: t(snapshot.usage.mode === "remaining" ? "usageRemaining" : "usageUsed"), submenu: usage });
  }

  items.push(
    separator,
    { label: menuText.newSession, onSelect: () => onAction({ type: "new-session" }) },
  );
  if (miniChat) items.push({ label: menuText.newMiniChat, onSelect: () => onAction({ type: "new-mini-chat" }) });
  if (platform === "macos") {
    items.push(
      { label: t("showApp"), onSelect: () => onAction({ type: "show-main-window" }) },
      separator,
      { label: t("quitApp"), onSelect: () => onAction({ type: "quit" }) },
    );
  } else {
    items.push(
      separator,
      { label: t("showWindow"), onSelect: () => onAction({ type: "show-main-window" }) },
      { label: t("hideWindow"), onSelect: () => onAction({ type: "hide-main-window" }) },
      separator,
      { label: menuText.close, onSelect: () => onAction({ type: "quit" }) },
    );
  }
  return items;
}

const svg = (body: string) => `data:image/svg+xml;utf8,${encodeURIComponent(body)}`;
const IDLE_ICON = svg(TRAY_GLYPH_SVG);
const UNSEEN_ICON = svg(TRAY_GLYPH_SVG.replace("</svg>", "<circle cx=\"27\" cy=\"5.5\" r=\"4\" fill=\"#000000\"/></svg>"));
const BUSY_ICON = svg(TRAY_GLYPH_SVG.replace("fill-opacity=\"0.3\"", "fill-opacity=\"0.45\"").replace("fill-opacity=\"0.643\"", "fill-opacity=\"0.9\""));

export class TrayController {
  private readonly platform: TrayMenuPlatform;
  private readonly onAction: (action: TrayAction) => void;
  private locale = "en";
  private snapshot: TraySnapshot | null = null;
  private lastKey = "";
  private readonly miniChat: boolean;

  constructor(platform: TrayMenuPlatform, onAction: (action: TrayAction) => void, miniChat = true) {
    this.platform = platform;
    this.onAction = onAction;
    this.miniChat = miniChat;
  }

  setLocale(locale: string): void {
    this.locale = locale;
    if (this.snapshot) this.render(this.snapshot);
  }

  update(snapshot: TraySnapshot): void {
    this.snapshot = snapshot;
    this.render(snapshot);
  }

  dispose(): void {
    Tray.set(null);
    this.snapshot = null;
    this.lastKey = "";
  }

  private render(snapshot: TraySnapshot): void {
    const key = JSON.stringify([this.locale, snapshot]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const counts = counted(snapshot.sessions, snapshot.approvals);
    const title = counts.approvals > 0 ? `◆ ${counts.approvals}` : counts.error > 0 ? `▲ ${counts.error}` : "";
    const options: TrayOptions = {
      tooltip: trayTooltip(counts, snapshot.sessions.length, this.locale),
      menu: trayMenu(snapshot, this.locale, this.platform, this.onAction, this.miniChat),
    };
    if (this.platform === "macos") {
      options.icon = counts.busy > 0 ? BUSY_ICON : counts.unseen > 0 ? UNSEEN_ICON : IDLE_ICON;
      options.title = title ? [{ text: title }] : [];
    } else {
      options.onClick = () => this.onAction({ type: this.platform === "linux" ? "toggle-main-window" : "show-main-window" });
    }
    Tray.set(options);
  }
}
