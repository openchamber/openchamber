import { withMissingCitations } from "@/lib/attachmentIdentity";
import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import { useInputStore } from "@/sync/input-store";

import type { createLiveDrafts } from "../../chat/live-drafts";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { ComposerApi } from "../../ui/composer/Composer";
import { restoredFiles } from "./queued-files";

type Drafts = Pick<ReturnType<typeof createLiveDrafts>, "edit">;
type Restore = NonNullable<ReturnType<typeof useInputStore.getState>["pendingComposerRestore"]>;

export function showPendingRestore(options: { restore: Restore; composerId: string; directory: string | null | undefined; key: string; drafts: Drafts; editor: ComposerApi }) {
  const { restore, composerId, directory, key, drafts, editor } = options;
  const target = restore.target.sessionId === composerId && restore.target.runtimeKey === getRuntimeKey()
    ? restore.target : createChatDraftIdentity(getRuntimeKey(), directory, composerId);
  const draft = useInputStore.getState().consumePendingComposerRestore(target);
  if (!draft) return;
  const attachments = restoredFiles(draft.files);
  const text = withMissingCitations(draft.text, attachments);
  drafts.edit(key, text, attachments);
  editor.setDraft({ text, attachments }, true);
  editor.focus();
}

export function addPendingFiles(options: { files: readonly AttachedFile[]; key: string; drafts: Drafts; editor: ComposerApi }) {
  const { files, key, drafts, editor } = options;
  const stored = files.filter((file) => file.draftAttachmentId);
  if (stored.length > 0) {
    editor.addCitedFiles(restoredFiles(stored.map((file) => ({ ...file, url: file.dataUrl }))));
    drafts.edit(key, editor.text(), editor.attachments());
  }
  const added = files.filter((file) => !file.draftAttachmentId);
  if (added.length > 0) editor.attach(added.map((file) => ({ name: file.filename, mimeType: file.mimeType, size: file.size, file: file.file })));
}
