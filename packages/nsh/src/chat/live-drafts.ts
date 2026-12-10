import { assignFilenames } from "../ui/composer/attachments";
import type { Attachment } from "../ui/composer/attachments";

export type LiveDraft = { text: string; attachments: Attachment[] };

const empty = (): LiveDraft => ({ text: "", attachments: [] });
const key = (name: string) => name.trim().toLowerCase();
const citations = (text: string) => new Set([...text.matchAll(/\[([^\]\n]+)\]/g)].map((match) => key(match[1])));

export function createLiveDrafts() {
  const drafts = new Map<string, LiveDraft>();
  const errors = new Map<string, string>();
  const sends = new Map<string, number>();
  const sending = new Map<string, number>();
  return {
    draft(session: string): LiveDraft {
      return drafts.get(session) ?? empty();
    },
    edit(session: string, text: string, attachments: Attachment[]): void {
      if (text.length === 0 && attachments.length === 0) drafts.delete(session);
      else drafts.set(session, { text, attachments });
      errors.delete(session);
    },
    move(from: string, to: string): void {
      if (from === to) return;
      if (!drafts.has(to) && drafts.has(from)) drafts.set(to, drafts.get(from)!);
      drafts.delete(from);
    },
    sent(session: string): number | null {
      if (sending.has(session)) return null;
      const token = (sends.get(session) ?? 0) + 1;
      sends.set(session, token);
      sending.set(session, token);
      drafts.delete(session);
      errors.delete(session);
      return token;
    },
    settled(session: string, token: number): void {
      if (sending.get(session) === token) sending.delete(session);
    },
    failed(session: string, message: LiveDraft, error: string, token: number): LiveDraft | null {
      if (sending.get(session) !== token) return null;
      sending.delete(session);
      const current = drafts.get(session) ?? empty();
      if (current.text.trim().length === 0 && current.attachments.length === 0) {
        drafts.set(session, message);
        errors.set(session, error);
        return message;
      }
      const present = new Set(current.attachments.map((attachment) => attachment.id));
      const used = current.attachments.map((attachment) => attachment.filename);
      const additions: Attachment[] = [];
      let messageText = message.text;
      for (const attachment of message.attachments) {
        if (present.has(attachment.id)) continue;
        const original = attachment.filename;
        const filename = used.some((name) => key(name) === key(original))
          ? assignFilenames([{ name: original }], used)[0]
          : original;
        if (filename !== original) messageText = messageText.replaceAll(`[${original}]`, `[${filename}]`);
        used.push(filename);
        additions.push({ ...attachment, filename });
      }
      let text = current.text.trim().length === 0 ? messageText : current.text;
      const cited = citations(text);
      for (const attachment of additions) {
        if (cited.has(key(attachment.filename))) continue;
        const lead = text.length > 0 && !/\s$/.test(text) ? " " : "";
        text = `${text}${lead}[${attachment.filename}] `;
        cited.add(key(attachment.filename));
      }
      if (text.length === 0 && additions.length === 0) return null;
      const draft = { text, attachments: [...current.attachments, ...additions] };
      drafts.set(session, draft);
      errors.set(session, error);
      return draft;
    },
    error(session: string): string | null {
      return errors.get(session) ?? null;
    },
  };
}
