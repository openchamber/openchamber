import { workDraftIdOfComposerKey, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { withoutShareLinkKeys } from "@/lib/received-pages/link";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import { hasUnloadedSessionDraftAttachments, SessionDraftTooLargeError, useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { restoredAttachedFile } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { createLiveDrafts, LiveDraft } from "../../chat/live-drafts";
import { t } from "../../lib/i18n";
import { promptAttachment } from "../../sources/live-source";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { dataUrlOf, type Attachment } from "../../ui/composer/attachments";
import { toast } from "../../ui/toast";

type Place = { projectId: string | null; targetFolderId?: string; lead: boolean };
type Published = { identity: ChatDraftIdentity; draft: LiveDraft; signature: string };

const page = crypto.randomUUID().slice(0, 8);
const files = new WeakMap<Attachment, Promise<AttachedFile>>();

async function readFile(attachment: Attachment): Promise<AttachedFile> {
  const id = `${page}-${attachment.id}`;
  if (attachment.restoredFile) {
    return { ...restoredAttachedFile({ ...attachment.restoredFile, filename: attachment.filename, mimeType: attachment.mimeType }), id };
  }
  const { mime: wireType, bytes } = await promptAttachment(attachment);
  const mime = attachment.file ? attachment.mimeType || wireType : wireType;
  const content = new Uint8Array(bytes);
  return {
    id, file: attachment.file ?? new File([content], attachment.filename, { type: mime }), dataUrl: dataUrlOf(mime, content),
    mimeType: mime, filename: attachment.filename, size: content.length, source: "local",
  };
}

const fileOf = (attachment: Attachment): Promise<AttachedFile> => {
  const known = files.get(attachment);
  if (known) return known;
  const read = readFile(attachment);
  files.set(attachment, read);
  read.catch(() => files.delete(attachment));
  return read;
};

const isFilled = ({ text, attachments }: LiveDraft) => Boolean(text.trim()) || attachments.length > 0;

export function publishSessionDrafts(drafts: Pick<ReturnType<typeof createLiveDrafts>, "onPersist">) {
  const places = new Map<string, Place>();
  const published = new Map<string, Published>();
  const writes = new Map<string, Promise<void>>();
  const warned = new Set<string>();

  const write = (draftId: string, task: () => Promise<void>) => {
    const next = (writes.get(draftId) ?? Promise.resolve()).then(task).catch((error: Error) => {
      if (!(error instanceof SessionDraftTooLargeError) || warned.has(draftId)) return;
      warned.add(draftId);
      toast.info(t("sessions.sidebar.draft.tooLarge"));
    }).finally(() => {
      if (writes.get(draftId) === next) writes.delete(draftId);
    });
    writes.set(draftId, next);
  };

  const publish = (identity: ChatDraftIdentity, draft: LiveDraft) => {
    const draftId = workDraftIdOfComposerKey(identity.sessionId);
    const place = draftId ? places.get(draftId) : undefined;
    const { directory } = identity;
    if (!draftId || !place || !directory || identity.runtimeKey !== getRuntimeKey()) return;
    const last = published.get(draftId);
    const isCurrent = captureRuntimeInstance();
    if (!isFilled(draft)) {
      const isKnown = last ? last.identity.directory === directory : useSessionDraftsStore.getState().drafts.some(({ id }) => id === draftId);
      if (!isKnown) return;
      published.delete(draftId);
      write(draftId, async () => {
        if (!isCurrent()) return;
        const store = useSessionDraftsStore.getState();
        if (hasUnloadedSessionDraftAttachments(draftId)) await store.save(draftId, { ...place, directory, text: "", mentions: [], attachments: [] });
        else await store.discard(draftId);
      });
      return;
    }
    const text = withoutShareLinkKeys(draft.text);
    const mentions = (draft.confirmedMentions ?? []).filter((mention) => text.includes(`@${mention}`));
    const signature = JSON.stringify([directory, place, text, mentions, draft.attachments.map(({ id, filename }) => [id, filename])]);
    if (last?.signature === signature) return;
    published.set(draftId, { identity, draft, signature });
    write(draftId, async () => {
      const attachments = await Promise.all(draft.attachments.map(fileOf));
      if (isCurrent()) await useSessionDraftsStore.getState().save(draftId, { ...place, directory, text, mentions, attachments });
    });
  };

  const notePlace = () => {
    const { open, workDraftId, selectedProjectId, targetFolderId, lead } = useSessionUIStore.getState().newSessionDraft;
    if (!open || !workDraftId) return;
    places.set(workDraftId, { projectId: selectedProjectId ?? null, targetFolderId, lead: lead === true });
    const last = published.get(workDraftId);
    if (last) publish(last.identity, last.draft);
  };
  notePlace();
  useSessionUIStore.subscribe(notePlace);
  drafts.onPersist(publish);

  const settled = () => Promise.resolve().then(() => Promise.allSettled([...writes.values()]));
  window.addEventListener("openchamber:flush-persisted-state", (event) => {
    if (event instanceof CustomEvent && event.detail?.waitUntil instanceof Function) event.detail.waitUntil(settled());
  });
  return { settled };
}
