import { getChatDraftIdentityKey, readChatDraft, readChatDraftClaimingFolderDraft, subscribeChatDraftDeletion, writeChatDraft, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { isMentionEntryInText } from "@/components/chat/composer/language/mentions";
import { signal, untracked } from "nsh";

import { assignFilenames, citationsIn } from "../ui/composer/attachments";
import type { Attachment } from "../ui/composer/attachments";

export type LiveDraft = { text: string; confirmedMentions?: string[]; attachments: Attachment[] };

const empty = (): LiveDraft => ({ text: "", attachments: [] });
const key = (name: string) => name.trim().toLowerCase();
const isEmpty = (draft: LiveDraft) => draft.text.trim().length === 0 && draft.attachments.length === 0;

function renameFiles(draft: LiveDraft, taken: ReadonlySet<string>, others: readonly Attachment[]): LiveDraft {
  const used = [...draft.attachments, ...others].map((file) => file.filename);
  const renamed = new Map<string, string>();
  const attachments = draft.attachments.map((file) => {
    if (!taken.has(key(file.filename))) return file;
    const filename = assignFilenames([{ name: file.filename }], used)[0];
    used.push(filename);
    renamed.set(key(file.filename), filename);
    return { ...file, filename };
  });
  return { ...draft, attachments, text: renameCitations(draft.text, renamed) };
}

// One pass, each citation by its own name: renaming one after another would rename a citation
// again when an earlier rename produced a name that is itself renamed.
const renameCitations = (text: string, renamed: ReadonlyMap<string, string>) =>
  text.replace(/\[([^\]\n]+)\]/g, (citation, name: string) => {
    const filename = renamed.get(key(name));
    return filename === undefined ? citation : `[${filename}]`;
  });

/**
 * `kept` with `incoming` added: incoming attachments it lacks, renamed (and their citations in the
 * incoming text) where a name is taken, and the incoming text after its own with a blank line
 * between, unless the two are the same (React's `restoreDraft` in `useComposerDraft.ts`). With
 * `goesOn` the incoming text is typing that continues the kept text, so it follows it directly.
 */
function merge(kept: LiveDraft, incoming: LiveDraft, goesOn = false): LiveDraft {
  const keptFiles = citationsIn(kept.text, kept.attachments);
  const incomingFiles = citationsIn(incoming.text, incoming.attachments);
  if (isEmpty(kept)) return { ...incoming, attachments: incomingFiles };
  if (isEmpty(incoming)) return { ...kept, attachments: keptFiles };
  const pictures = incomingFiles.filter((file, index) =>
    file.documentId !== undefined && incomingFiles.findIndex((other) => other.documentId === file.documentId) !== index);
  const namedInDocument = new Set(pictures.map((picture) => key(picture.filename)));
  if (keptFiles.some((file) => namedInDocument.has(key(file.filename)) && !pictures.some((picture) => picture.id === file.id))) {
    return merge(renameFiles({ ...kept, attachments: keptFiles }, namedInDocument, incomingFiles), incoming, goesOn);
  }
  const present = new Set(keptFiles.map((attachment) => attachment.id));
  const used = keptFiles.map((attachment) => attachment.filename);
  const additions: Attachment[] = [];
  const renamed = new Map<string, string>();
  for (const attachment of incomingFiles) {
    if (present.has(attachment.id)) continue;
    const original = attachment.filename;
    const filename = used.some((name) => key(name) === key(original))
      ? assignFilenames([{ name: original }], used)[0]
      : original;
    if (filename !== original) renamed.set(key(original), filename);
    used.push(filename);
    additions.push({ ...attachment, filename });
  }
  const incomingText = renameCitations(incoming.text, renamed);
  const text = goesOn ? kept.text + incomingText : kept.text.trim().length > 0 && kept.text !== incomingText
    ? [kept.text, incomingText].filter((part) => part.trim().length > 0).join("\n\n")
    : incomingText;
  return { text, confirmedMentions: [...new Set([...(kept.confirmedMentions ?? []), ...(incoming.confirmedMentions ?? [])])], attachments: [...keptFiles, ...additions] };
}

export type DraftField = { key: () => string; shown: () => LiveDraft | null };

const sameDraft = (one: LiveDraft, other: LiveDraft) => one.text === other.text
  && one.attachments.length === other.attachments.length && one.attachments.every((file, index) => file.id === other.attachments[index].id);

export function draftsOfField(drafts: ReturnType<typeof createLiveDrafts>, field: DraftField): ReturnType<typeof createLiveDrafts> {
  return {
    ...drafts,
    edit: (session, text, attachments, entries) => drafts.edit(session, text, attachments, entries, field),
    sent: (session, owner = session) => drafts.sent(session, owner, field),
    sentAlongside: (session) => drafts.sentAlongside(session, field),
    restore: (session, message, token, owner = session) => drafts.restore(session, message, token, owner, field),
    failed: (session, message, error, token, owner = session) => drafts.failed(session, message, error, token, owner, field),
    recover: (identity, text, confirmedMentions, attachments = []) => drafts.recover(identity, text, confirmedMentions, attachments, field),
  };
}

export function createLiveDrafts() {
  const drafts = new Map<string, LiveDraft>();
  const identities = new Map<string, ChatDraftIdentity>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const saves = new Set<(identity: ChatDraftIdentity, draft: LiveDraft) => void>();
  const persist = (session: string) => {
    clearTimeout(timers.get(session));
    timers.delete(session);
    const identity = identities.get(session);
    if (!identity) return;
    const draft = drafts.get(session);
    writeChatDraft(identity, draft?.text ?? "", draft?.confirmedMentions ?? []);
    for (const listener of saves) listener(identity, draft ?? empty());
  };
  const flush = (session: string) => {
    if (timers.has(session)) persist(session);
  };
  const bind = (session: string, identity: ChatDraftIdentity | null) => {
    if (!identity || !session || identity.sessionId?.startsWith("btw-pending:")) return;
    const previous = identities.get(session);
    if (previous && getChatDraftIdentityKey(previous) === getChatDraftIdentityKey(identity)) return;
    flush(session);
    identities.set(session, identity);
    const outgoing = drafts.get(session);
    writers.delete(session);
    const saved = readChatDraftClaimingFolderDraft(identity);
    if (saved.text) drafts.set(session, merge({
      text: saved.text, confirmedMentions: [...saved.confirmedMentions], attachments: [],
    }, outgoing ?? empty()));
    if (outgoing) {
      persist(session);
      if (previous && outgoing.text) writeChatDraft(previous, "", []);
    }
  };
  const deletions = new Set<(session: string) => void>();
  subscribeChatDraftDeletion((deleted) => {
    for (const [session, identity] of identities) {
      if (getChatDraftIdentityKey(identity) !== getChatDraftIdentityKey(deleted)) continue;
      clearTimeout(timers.get(session));
      timers.delete(session);
      drafts.delete(session);
      for (const listener of deletions) listener(session);
    }
  });
  const errors = signal<ReadonlyMap<string, string>>(new Map());
  const returns = signal<ReadonlyMap<string, { count: number; field: DraftField | null; writer: DraftField | undefined; before: LiveDraft }>>(new Map());
  const writers = new Map<string, DraftField>();
  const wrote = (session: string, field?: DraftField) => {
    if (field && untracked(field.key) === session) writers.set(session, field);
    else writers.delete(session);
  };
  const noteReturn = (session: string, before: LiveDraft, field?: DraftField) => {
    const noted = untracked(returns);
    returns.set(new Map(noted).set(session, {
      count: (noted.get(session)?.count ?? 0) + 1, field: field && untracked(field.key) === session ? field : null, writer: writers.get(session), before,
    }));
    wrote(session, field);
  };
  const heldBy = (session: string, field?: DraftField): LiveDraft => {
    const stored = drafts.get(session) ?? empty();
    const writer = writers.get(session);
    return field && writer && writer !== field && untracked(field.key) === session ? untracked(field.shown) ?? stored : stored;
  };
  const sending = signal<ReadonlyMap<string, { token: number; scope: string; owner: string }>>(new Map());
  let nextToken = 0;
  const settled = (session: string, token: number): void => {
    const pending = untracked(sending);
    const send = pending.get(session);
    if (send?.token !== token) return;
    const next = new Map(pending);
    next.delete(send.owner);
    next.delete(send.scope);
    sending.set(next);
  };
  const clearError = (session: string): void => {
    const current = untracked(errors);
    if (!current.has(session)) return;
    const next = new Map(current);
    next.delete(session);
    errors.set(next);
  };
  const restore = (session: string, message: LiveDraft, token: number, owner = session, field?: DraftField): LiveDraft | null => {
    if (untracked(sending).get(owner)?.token !== token) return null;
    // As React restores a failed send: what was typed since, then the sent message.
    const draft = merge(heldBy(session, field), message);
    if (!isEmpty(draft)) drafts.set(session, draft);
    persist(session);
    return draft;
  };
  return {
    bind, flush,
    onPersist(listener: (identity: ChatDraftIdentity, draft: LiveDraft) => void) {
      saves.add(listener);
      return () => { saves.delete(listener); };
    },
    onDelete(listener: (session: string) => void) {
      deletions.add(listener);
      return () => { deletions.delete(listener); };
    },
    draft(session: string): LiveDraft {
      return drafts.get(session) ?? empty();
    },
    edit(session: string, text: string, attachments: Attachment[], entries = drafts.get(session)?.confirmedMentions ?? [], field?: DraftField): void {
      wrote(session, field);
      if (text.length === 0 && attachments.length === 0) drafts.delete(session);
      else drafts.set(session, { text, attachments, confirmedMentions: entries.filter((entry) => isMentionEntryInText(entry, text)) });
      clearTimeout(timers.get(session));
      timers.set(session, setTimeout(() => persist(session), 500));
      clearError(session);
    },
    move(from: string, to: string): void {
      if (from === to) return;
      const moved = drafts.get(from);
      if (moved) {
        drafts.set(to, merge(drafts.get(to) ?? empty(), moved));
        writers.delete(from);
        writers.delete(to);
        drafts.delete(from);
        persist(to);
        persist(from);
      }
      const current = untracked(errors);
      const error = current.get(from);
      if (error !== undefined) {
        const next = new Map(current).set(to, error);
        next.delete(from);
        errors.set(next);
      }
    },
    hand(from: string, left: Pick<LiveDraft, "text" | "attachments">, handed: Pick<LiveDraft, "text" | "attachments">, to: string): void {
      const source = drafts.get(from) ?? empty();
      const within = (part: Pick<LiveDraft, "text" | "attachments">): LiveDraft =>
        ({ text: part.text, attachments: [...part.attachments], confirmedMentions: (source.confirmedMentions ?? []).filter((entry) => isMentionEntryInText(entry, part.text)) });
      drafts.set(to, merge(drafts.get(to) ?? empty(), within(handed), true));
      writers.delete(from);
      writers.delete(to);
      const rest = within(left);
      if (isEmpty(rest)) drafts.delete(from);
      else drafts.set(from, rest);
      persist(to);
      persist(from);
    },
    isSending(session: string): boolean {
      return sending().has(session);
    },
    sentAlongside(session: string, field?: DraftField) {
      wrote(session, field);
      const token = ++nextToken;
      const owner = `${session}\n${token}`;
      drafts.delete(session);
      persist(session);
      clearError(session);
      sending.set(new Map(untracked(sending)).set(owner, { token, scope: owner, owner }));
      return { token, owner };
    },
    sent(session: string, owner = session, field?: DraftField): number | null {
      const pending = untracked(sending);
      if (pending.has(owner) || pending.has(session)) return null;
      wrote(session, field);
      const token = ++nextToken;
      drafts.delete(session);
      persist(session);
      clearError(session);
      const send = { token, scope: session, owner };
      sending.set(new Map(pending).set(owner, send).set(session, send));
      return token;
    },
    settled,
    restore,
    failed(session: string, message: LiveDraft, error: string | null, token: number, owner = session, field?: DraftField): LiveDraft | null {
      const before = drafts.get(session) ?? empty();
      const draft = restore(session, message, token, owner, field);
      if (!draft) return null;
      if (error !== null) errors.set(new Map(untracked(errors)).set(session, error));
      noteReturn(session, before, field);
      settled(owner, token);
      return draft;
    },
    recover(identity: ChatDraftIdentity, text: string, confirmedMentions: Iterable<string>, attachments: Attachment[] = [], field?: DraftField): void {
      const identityKey = getChatDraftIdentityKey(identity);
      const open = [...identities].find(([, bound]) => getChatDraftIdentityKey(bound) === identityKey)?.[0];
      const incoming = { text, confirmedMentions: [...confirmedMentions], attachments };
      if (open !== undefined) {
        const before = drafts.get(open) ?? empty();
        drafts.set(open, merge(heldBy(open, field), incoming));
        persist(open);
        noteReturn(open, before, field);
        return;
      }
      const saved = readChatDraft(identity);
      const draft = merge({ text: saved.text, confirmedMentions: [...saved.confirmedMentions], attachments: [] }, incoming);
      writeChatDraft(identity, draft.text, draft.confirmedMentions ?? []);
    },
    returned(session: string): number {
      return returns().get(session)?.count ?? 0;
    },
    returnedTo(session: string, field: DraftField): boolean {
      const last = untracked(returns).get(session);
      if (!last) return false;
      if (last.field) return last.field === field;
      if (!last.writer || last.writer === field) return true;
      const shown = untracked(field.shown);
      return shown === null || sameDraft(shown, last.before);
    },
    error(session: string): string | null {
      return errors().get(session) ?? null;
    },
  };
}
