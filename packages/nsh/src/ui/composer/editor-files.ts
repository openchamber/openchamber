import { effect, signal, untracked } from "nsh";
import type { PasteEvent } from "nsh";
import { PastedFiles } from "openchamber-native";

import { richTextFromClipboard } from "@/components/chat/composer/richTextPaste";
import { buildImagePasteInsertion, shouldWrapSelectionAsLink, withInlineInsertionBoundaries } from "@/components/chat/composer/text";
import { withoutShareLinkKeys } from "@/lib/received-pages/link";
import { bareSessionId } from "@/lib/sessionLinks";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { toast } from "../toast";
import { intakeFile, isDocument, MAX_ATTACHMENT_BYTES, tooLargeMessage, type Intake, type SaveMode } from "./attachment-intake";
import { allocateComposerAttachmentId, assignAttachmentFilenames, citationOf, mimeTypeOf, nextPastedContextFilename, reserveAttachmentIds, type Attachment, type IncomingFile } from "./attachments";
import { pickComposerFiles, pickComposerPhoto } from "./file-picker";
import type { ChipIcon } from "./chipIcons";
import { isLargePaste } from "./largePaste";
import { createPastedIds, type PastedId, type TextChange } from "./triggers";

const DOUBLE_PASTE_WINDOW_MS = 1000;

type Span = { from: number; to: number };
export type LinkRead = { links: readonly string[]; done: Promise<void> };
export type LinkChip = { link: string; title: string; hint?: string; icon?: ChipIcon };

export type EditorWrite = { over?: Span; before?: string; pasted?: string | null; focus?: boolean; select?: { start: number; end: number } };

export type DraftLanguage = {
  onText: (text: string, mentions: readonly string[]) => void;
  sessionLinkFor: (sessionId: string) => Promise<LinkChip | null>;
  readPastedLinks?: (text: string) => LinkRead | null;
  isReferenceLink: (url: string) => boolean;
};

export type PasteChoice = {
  id: number;
  kind: "text" | "documents";
  resolve: (action: "inline" | "attach", chosen: boolean, text?: string) => void;
};

type PasteOffer = { id: number } & (
  | ({ kind: "text"; text: string; expected: string } & Span)
  | { kind: "documents"; files: IncomingFile[]; source: Attachment["source"] }
);

export type EditorFilesApi = {
  attach: (files: IncomingFile[]) => void;
  addCitedFiles: (attachments: readonly Attachment[]) => void;
};

export type EditorFilesOptions = {
  text: () => string;
  selection: () => { start: number; end: number };
  attachments: () => Attachment[];
  addAttachments: (added: Attachment[]) => void;
  addCited: (added: readonly Attachment[]) => void;
  edit: (action: () => "changes" | "done") => void;
  write: (text: string, options?: EditorWrite) => void;
  focus: () => void;
  draftGuard: () => () => boolean;
  shell: () => boolean;
  textOnly: () => boolean;
  imageSaveMode: () => SaveMode;
  setNotice: (text: string | null) => void;
  onChoice: (choice: PasteChoice | null) => void;
  language: () => DraftLanguage | undefined;
  showLinkChip: (chip: LinkChip) => void;
};

let nextPasteOfferId = 1;

const pictureNames = (intakes: readonly Intake[]) => intakes.flatMap((intake) => intake.files.slice(1).map((file) => file.name));
const isPicture = (file: IncomingFile) => file.mimeType.startsWith("image/");

export function createEditorFiles(options: EditorFilesOptions) {
  const { text, selection, edit, write, draftGuard } = options;
  const offer = signal<PasteOffer | null>(null);
  const pastedIds = createPastedIds();
  const pendingIntake = new Set<Promise<void>>();
  const holdSendUntil = (work: Promise<void>) => {
    pendingIntake.add(work);
    void work.finally(() => pendingIntake.delete(work)).catch(() => undefined);
  };
  const linkReads = new Map<string, Promise<void>>();
  const readPastedLinks = (pasted: string) => {
    const read = options.shell() ? null : options.language()?.readPastedLinks?.(pasted);
    if (!read) return;
    for (const link of read.links) linkReads.set(link, read.done);
    void read.done.finally(() => {
      for (const link of read.links) if (linkReads.get(link) === read.done) linkReads.delete(link);
    }).catch(() => undefined);
  };
  const attachedNames = () => options.attachments().map((attachment) => attachment.filename);

  const insert = (value: string, how?: EditorWrite) => edit(() => {
    write(value, how);
    return "changes";
  });

  const land = (intakes: Intake[], source: Attachment["source"], leadingText: string, isCurrent: () => boolean) => {
    for (const { error, asPath } of intakes) {
      if (error) toast.error(error);
      else if (asPath) toast.info(t("chat.fileAttachment.toast.documentAttachedAsPath", { name: asPath }));
    }
    const groups = intakes.filter((intake) => intake.files.length > 0);
    if (groups.length === 0 && !leadingText) return;
    edit(() => {
      if (!isCurrent()) return "done";
      const taken = attachedNames();
      const cited: string[] = [];
      const added = groups.flatMap(({ files: [main, ...pictures] }) => {
        const [name] = assignAttachmentFilenames([main], [...taken, ...pictures.map((file) => file.name)]);
        cited.push(name);
        taken.push(name, ...pictures.map((file) => file.name));
        return [{ ...main, name }, ...pictures].map(({ name: filename, ...file }): Attachment => ({ ...file, id: allocateComposerAttachmentId(), filename, source }));
      });
      if (added.length > 0) options.addAttachments(added);
      const citations = cited.map(citationOf).join(" ");
      const before = text();
      write(withInlineInsertionBoundaries(
        citations ? buildImagePasteInsertion(leadingText, citations) : leadingText,
        before.slice(0, selection().start),
        before.slice(selection().end),
      ), { focus: true, pasted: leadingText || null });
      return "changes";
    });
  };

  const readDocuments = async (files: IncomingFile[], prepare: (file: IncomingFile, reserved: string[]) => Intake | Promise<Intake>, incomingNames: string[]) => {
    const done: Intake[] = [];
    for (const file of files) done.push(await prepare(file, [...attachedNames(), ...incomingNames, ...pictureNames(done)]));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const taken = new Set(attachedNames().map((name) => name.toLowerCase()));
      const clash = done.findIndex((intake) => pictureNames([intake]).some((name) => taken.has(name.toLowerCase())));
      if (clash < 0) break;
      const others = done.filter((_, index) => index !== clash);
      done[clash] = await prepare(files[clash], [...attachedNames(), ...incomingNames, ...pictureNames(others)]);
    }
    return done;
  };

  const attachNow = (incoming: IncomingFile[], source: Attachment["source"], leadingText: string, isCurrent: () => boolean, documentsAsIs = false) => {
    const incomingNames = incoming.map((file) => file.name);
    const prepare = (file: IncomingFile, reserved: string[]) =>
      intakeFile(file, reserved, isPicture(file) ? options.imageSaveMode() : documentsAsIs && isDocument(file) ? "instead" : "attach");
    const intake = (files: IncomingFile[], lead: string) => {
      if (files.length === 0 && !lead) return;
      const landRead = (read: Promise<Intake[]>) => {
        holdSendUntil(read.then((intakes) => land(intakes, source, lead, isCurrent)));
      };
      if (files.some(isDocument)) {
        landRead(readDocuments(files, prepare, incomingNames));
        return;
      }
      const results = files.map((file) => prepare(file, []));
      const ready = results.filter((result): result is Intake => !(result instanceof Promise));
      if (ready.length === results.length) land(ready, source, lead, isCurrent);
      else landRead(Promise.all(results));
    };
    intake(incoming.filter(isPicture), leadingText);
    intake(incoming.filter((file) => !isPicture(file)), "");
  };

  const attach = (incoming: IncomingFile[], source: Attachment["source"] = "paste", leadingText = "", isCurrent = draftGuard()) => {
    if (incoming.length === 0 && !leadingText) return;
    const behavior = useUIStore.getState().documentAttachBehavior;
    const documents = behavior === "ask" ? incoming.filter(isDocument) : [];
    attachNow(incoming.filter((file) => !documents.includes(file)), source, leadingText, isCurrent, behavior === "save");
    if (documents.length > 0) offer.set({ id: nextPasteOfferId++, kind: "documents", files: documents, source });
  };

  const pickFiles = async () => {
    if (options.textOnly()) return;
    const isCurrent = draftGuard();
    const picked = await pickComposerFiles(MAX_ATTACHMENT_BYTES);
    if (!isCurrent()) return;
    if (picked.tooLarge) toast.error(tooLargeMessage(picked.tooLarge));
    attach(picked.files, "pick", "", isCurrent);
  };

  const pickPhoto = async () => {
    if (options.textOnly()) return;
    const isCurrent = draftGuard();
    const photo = await pickComposerPhoto();
    if (isCurrent()) attach(photo, "pick", "", isCurrent);
  };

  const attachText = (pasted: string, over: Span) => edit(() => {
    const content = withoutShareLinkKeys(pasted);
    const filename = nextPastedContextFilename(attachedNames());
    options.addAttachments([
      { id: allocateComposerAttachmentId(), filename, mimeType: "text/plain", size: new TextEncoder().encode(content).length, source: "large-paste", text: content },
    ]);
    const current = text();
    write(withInlineInsertionBoundaries(citationOf(filename), current.slice(0, over.from), current.slice(over.to)), { focus: true, over });
    return "changes";
  });

  const wrapSelectionAsLink = (url: string): boolean => {
    const { start, end } = selection();
    const selected = text().slice(start, end);
    if (end <= start || !shouldWrapSelectionAsLink(url, selected)) return false;
    const link = `[${selected}](${url})`;
    insert(link, { over: { from: start, to: end }, select: { start: start + link.length, end: start + link.length } });
    return true;
  };

  const readCopiedFiles = async (uris: PasteEvent["uris"], pasteHasFiles: boolean) => {
    const isCurrent = draftGuard();
    const read = await PastedFiles.read(uris, MAX_ATTACHMENT_BYTES);
    if (!isCurrent()) return;
    if (!read) {
      if (!pasteHasFiles) options.setNotice("Copied file paths are not read by this platform; use Add attachment");
      return;
    }
    if (read.tooLarge.length > 0) toast.error(tooLargeMessage(read.tooLarge[0]));
    else if (read.rejected.length > 0) toast.error(t("chat.chatInput.toast.attachNamedFailed", { name: read.rejected[0] }));
    attach(
      read.items.map((file) => ({
        name: file.filename,
        mimeType: file.mime,
        size: file.size,
        file: new File([file.bytes], file.filename, { type: file.mime }),
      })),
      "paste",
      "",
      isCurrent,
    );
  };

  let inlinePaste: ({ text: string; draft: string; at: number } & Span) | null = null;

  const takesLargePaste = (content: string): boolean => {
    const over = { from: selection().start, to: selection().end };
    const behavior = useUIStore.getState().largeTextPasteBehavior;
    if (options.shell() || behavior === "inline" || !isLargePaste(content)) return false;
    if (behavior === "attach") {
      attachText(content, over);
      return true;
    }
    if (behavior === "ask") {
      offer.set({ id: nextPasteOfferId++, kind: "text", ...over, text: content, expected: text() });
      return true;
    }
    const first = inlinePaste;
    inlinePaste = null;
    const before = text();
    if (first && first.text === content && Date.now() - first.at < DOUBLE_PASTE_WINDOW_MS && first.draft === before && over.from === first.to && over.to === first.to) {
      attachText(content, { from: first.from, to: first.to });
      return true;
    }
    inlinePaste = { text: content, from: over.from, to: over.from + content.length, draft: before.slice(0, over.from) + content + before.slice(over.to), at: Date.now() };
    return false;
  };

  const formattedText = ({ text: plain, html }: PasteEvent): string => {
    if (!html || options.shell()) return plain;
    return richTextFromClipboard(
      { types: ["text/plain", "text/html"], getData: (type: string) => (type === "text/html" ? html : type === "text/plain" ? plain : "") },
      { isReferenceLink: (url) => options.language()?.isReferenceLink(url) === true },
    ) ?? plain;
  };

  const onPaste = (event: PasteEvent) => {
    if (options.textOnly()) {
      if (event.text) insert(event.text);
      return;
    }
    options.setNotice(null);
    if (event.tooLarge.length > 0) toast.error(tooLargeMessage(event.tooLarge[0].name));
    if (event.text && !options.shell() && wrapSelectionAsLink(event.text.trim())) return;
    const content = formattedText(event);
    const files: IncomingFile[] = event.files.map((file) => ({
      name: file.name || "image.png",
      mimeType: file.type || mimeTypeOf(file.name),
      size: file.size,
      file,
    }));
    if (files.length > 0) attach(files, "paste", files.some(isPicture) ? content : "");
    if (event.uris.length > 0) void readCopiedFiles(event.uris, files.length > 0);
    if (files.length > 0 || event.uris.length > 0 || event.tooLarge.length > 0 || !content) return;
    if (takesLargePaste(content)) return;
    const sessionId = options.shell() ? null : bareSessionId(content);
    edit(() => {
      if (sessionId) pastedIds.expect(sessionId);
      write(content, { pasted: content });
      return "changes";
    });
    readPastedLinks(content);
  };

  const linkPastedSession = async (range: PastedId) => {
    const isCurrent = draftGuard();
    const session = await options.language()?.sessionLinkFor(range.sessionId);
    if (!pastedIds.settle(range) || !session || !isCurrent()) return;
    const { sessionId, from, to } = range;
    const current = text();
    if (current.slice(from, to) !== sessionId) return;
    if (!/^$|[\s.,;:!?)]/.test(current.charAt(to)) || current.endsWith(session.link.slice(0, -sessionId.length), from)) return;
    const shifted = (position: number) => (position <= from ? position : position < to ? from + session.link.length : position + session.link.length - sessionId.length);
    options.showLinkChip(session);
    insert(session.link, { over: { from, to }, select: { start: shifted(selection().start), end: shifted(selection().end) } });
  };

  const resolveOffer: PasteChoice["resolve"] = (action, _chosen, typedText) => {
    const current = untracked(offer);
    if (!current) return;
    offer.set(null);
    if (current.kind === "documents") {
      attachNow(current.files, current.source, "", draftGuard(), action === "attach");
      if (typedText) insert(typedText);
      options.focus();
      return;
    }
    const over = { from: current.from, to: current.to };
    if (action === "attach") {
      attachText(current.text, over);
      if (typedText) insert(typedText);
      return;
    }
    insert(current.text + (typedText ?? ""), { focus: true, over, pasted: current.text });
    readPastedLinks(current.text);
  };

  let waitingSend = 0;
  let shownOfferId: number | null = null;
  effect(() => {
    const current = offer();
    if ((current?.id ?? null) === shownOfferId) return;
    shownOfferId = current?.id ?? null;
    options.onChoice(current && { id: current.id, kind: current.kind, resolve: resolveOffer });
  });

  return {
    draftGuard,
    holdSend(): () => void {
      let release: () => void = () => {};
      const work = new Promise<void>((resolve) => { release = resolve; });
      pendingIntake.add(work);
      return () => {
        pendingIntake.delete(work);
        release();
      };
    },
    attach,
    addCitedFiles(attachments: readonly Attachment[]) {
      reserveAttachmentIds(attachments);
      options.addCited(attachments);
    },
    pickFiles,
    pickPhoto,
    insertInline: (value: string) => edit(() => {
      const { start, end } = selection();
      write(withInlineInsertionBoundaries(value, text().slice(0, start), text().slice(end)), { focus: true });
      return "changes";
    }),
    onPaste,
    offered: () => offer() !== null,
    closeOffer: () => offer.set(null),
    keepInline: () => resolveOffer("inline", true),
    forgetPastedIds: () => pastedIds.clear(),
    onTextChange(value: string, change: TextChange) {
      const landed = pastedIds.change(value, change);
      if (landed) void linkPastedSession(landed);
      const current = untracked(offer);
      if (current?.kind === "text" && current.expected !== value) offer.set(null);
    },
    afterReading(run: () => void): boolean {
      const sent = text();
      const waited = [...pendingIntake];
      if (!options.shell()) for (const [link, done] of linkReads) if (sent.includes(link)) waited.push(done);
      if (waited.length === 0) return false;
      const isCurrent = draftGuard();
      const wanted = ++waitingSend;
      void Promise.allSettled(waited).then(() => edit(() => {
        if (wanted === waitingSend && isCurrent()) run();
        return "done";
      }));
      return true;
    },
    dropWaitingSend: () => { waitingSend += 1; },
  };
}
