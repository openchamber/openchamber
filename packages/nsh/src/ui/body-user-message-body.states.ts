import type { ContextPartPayload } from "@/lib/messages/contextParts";
import type { Part } from "@/lib/opencode/model";

export type UserMessageBodyOptions = {
  text?: "short" | "long" | "translated" | "rtl" | "mention" | "none";
  actions?: "full" | "copy" | "none";
  attachment?: boolean;
  copied?: boolean;
  pending?: boolean;
  mobile?: boolean;
  alwaysShow?: boolean;
  surface?: "mini-chat" | "peek";
  part?: "actions";
  origin?: "titled" | "untitled";
  leadReturn?: boolean;
  hiddenContext?: boolean;
  pinned?: boolean;
  pinPending?: boolean;
  extra?: boolean;
  noTimestamp?: boolean;
  width?: number;
  rtl?: boolean;
};

export type UserMessageBodyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  options: UserMessageBodyOptions;
};

const state = (name: string, options: UserMessageBodyOptions = {}): UserMessageBodyState => ({
  id: `body-user-message-body-${name}`,
  width: options.width ?? 520,
  direction: options.rtl ? "rtl" : "ltr",
  options,
});

const actions = (name: string, options: UserMessageBodyOptions = {}) => state(`actions-${name}`, { ...options, part: "actions" });

export const userMessageBodyStates: readonly UserMessageBodyState[] = [
  state("text"),
  state("long-collapsed", { text: "long" }),
  state("hidden-context", { hiddenContext: true }),
  state("lead-return", { leadReturn: true }),
  state("prompt-origin", { origin: "titled" }),
  state("prompt-origin-untitled", { origin: "untitled" }),
  state("footer-all", { text: "long", leadReturn: true, origin: "titled" }),
  state("attachment", { attachment: true }),
  state("attachment-only", { attachment: true, text: "none" }),
  state("mention", { text: "mention" }),
  state("translated", { text: "translated" }),
  state("narrow", { text: "long", origin: "titled", width: 200 }),
  state("rtl", { text: "rtl", rtl: true, leadReturn: true }),
  actions("full"),
  actions("pending", { pending: true }),
  actions("copied", { copied: true }),
  actions("copy-only", { actions: "copy" }),
  actions("none", { actions: "none" }),
  actions("no-text", { text: "none" }),
  actions("no-timestamp", { noTimestamp: true }),
  actions("peek", { surface: "peek" }),
  actions("mini-chat", { surface: "mini-chat" }),
  actions("pinned", { pinned: true }),
  actions("pin-pending", { pinPending: true }),
  actions("extra", { extra: true }),
  actions("always", { alwaysShow: true }),
  actions("mobile", { mobile: true, width: 360 }),
  actions("mobile-pending", { mobile: true, pending: true, width: 360 }),
  actions("narrow", { width: 200 }),
  actions("rtl", { rtl: true }),
];

export const userMessageTexts = {
  short: "Run the tests again and summarize the failures.",
  long: "Refactor the session list so that the selected row stays visible after a reload, keep the keyboard focus on the row, and make sure the right-to-left layout mirrors the unread dot and the actions. Then run the tests and open a pull request with a short summary of what changed.",
  translated: "Перевір, будь ласка, чи всі переклади інтерфейсу оновлено після останньої зміни налаштувань, і склади короткий звіт.",
  rtl: "شغّل الاختبارات مرة أخرى ولخّص الأخطاء التي ظهرت في التقرير الأخير، ثم افتح طلب دمج يحتوي على ملخص قصير للتغييرات.",
  mention: "@review check the last commit before merging",
} as const;

export const userMessageCreatedAt = new Date(2024, 2, 5, 14, 30).getTime();
export const userMessageOrigin = { sessionID: "ses_origin", title: "Release checklist for the desktop build" };
export const userMessageLeadReturn = { awayMinutes: 90, turns: 3, atLeast: false, questions: 0 };

const quotes = ["First quoted reply line", "Second quoted reply line"];

type ChatQuoteContext = { kind: "chat-quote"; quote: string; text: string };
type LeadReturnContext = { kind: "lead-return"; awayMinutes: number; turns: number; atLeast: boolean; questions: number };

const quoteContext = (quote: string): ChatQuoteContext => ({ kind: "chat-quote", quote, text: "" });
const leadReturnContext: LeadReturnContext = { kind: "lead-return", ...userMessageLeadReturn };

export const userMessageContexts = new Map<string, ContextPartPayload>([
  ...quotes.map((quote, index): [string, ContextPartPayload] => [`prt_quote_${index}`, quoteContext(quote)]),
  ["prt_lead_return", leadReturnContext],
]);

export const userMessageCollapsedPartIds: ReadonlySet<string> = new Set(["prt_quote_1"]);

const base = { sessionID: "ses_user_message", messageID: "msg_user_message" };

export function userMessageParts(options: UserMessageBodyOptions): Part[] {
  const parts: Part[] = [];
  const text = options.text ?? "short";
  if (text !== "none") parts.push({ ...base, id: "prt_text", type: "text", text: userMessageTexts[text] });
  if (options.hiddenContext) {
    for (const [index, quote] of quotes.entries()) {
      const id = `prt_quote_${index}`;
      parts.push({ ...base, id, type: "text", text: quote, metadata: { openchamberContext: quoteContext(quote) } });
    }
  }
  if (options.leadReturn) {
    parts.push({
      ...base, id: "prt_lead_return", type: "text", text: "lead return",
      metadata: { openchamberContext: leadReturnContext },
    });
  }
  if (options.attachment) {
    parts.push({ ...base, id: "prt_file", type: "file", filename: "notes/release-plan.txt", mime: "text/plain", url: "data:text/plain,Plan" });
  }
  return parts;
}

export function userMessageProps(options: UserMessageBodyOptions) {
  return {
    parts: userMessageParts(options),
    isPending: options.pending ?? false,
    messageCreatedAt: options.noTimestamp ? null : userMessageCreatedAt,
    isMobile: options.mobile ?? false,
    alwaysShowActions: options.alwaysShow ?? options.mobile ?? false,
    hasTouchInput: options.mobile ?? false,
    hasTextContent: (options.text ?? "short") !== "none",
    copiedMessage: options.copied ?? false,
    contextPinned: options.pinned ?? false,
    contextPinPending: options.pinPending ?? false,
    userMessagePart: options.part ?? "bubble",
    promptOrigin: options.origin === "titled" ? userMessageOrigin
      : options.origin === "untitled" ? { sessionID: userMessageOrigin.sessionID } : undefined,
    agentMention: options.text === "mention" ? { name: "review", token: "@review" } : undefined,
  };
}

export type UserMessageHandler = "copy" | "snippet" | "select" | "pin" | "fork" | "revert";

export function userMessageHandlers(options: UserMessageBodyOptions): readonly UserMessageHandler[] {
  if (options.actions === "none") return [];
  if (options.actions === "copy") return ["copy"];
  return ["copy", "snippet", "select", "pin", "fork", "revert"];
}

export const userMessageExtraAction = { id: "export-quote", label: "Export as a quote card" };
