import type { PromptAttachment } from "openchamber-native";
import { isLikelyAbsolutePath, toServerFileUrl } from "@/components/chat/composer/attachments/filePaths";
import { findMissingPaths } from "@/components/chat/composer/attachments/inlineMentionAttachments";
import { isFileMentionCandidate, scanMentions } from "@/components/chat/composer/language/mentions";
import { opencodeClient } from "@/lib/opencode/client";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { isReadOnSendMentionFilename, prepareAttachmentFiles } from "@/sync/attachment-files";

import { t } from "../../lib/i18n";
import type { ComposerMessage } from "../../ui/composer/Composer";

export class MentionReadError extends Error {}

export async function prepareMentionAttachments(
  message: ComposerMessage,
  directory: string,
  agentNames: readonly string[],
  assertRuntime: () => void,
): Promise<PromptAttachment[]> {
  const confirmedMentions = new Set(message.confirmedMentions);
  const knownAgentNames = new Set(agentNames.map((name) => name.toLowerCase()));
  const root = directory.replace(/\\/g, "/").replace(/\/+$/, "");
  const existing = new Set(message.attachments.map((attachment) => attachment.restoredFile?.url));
  const mentions = new Map<string, string>();
  for (const { name } of scanMentions(message.text, confirmedMentions)) {
    if (!isFileMentionCandidate(name, { confirmedMentions, knownAgentNames })) continue;
    const normalized = name.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!isLikelyAbsolutePath(name) && !directory) continue;
    const path = (isLikelyAbsolutePath(name) ? normalized : `${root}/${normalized}`).replace(/\/+/g, "/");
    const filename = path.split("/").pop();
    if (filename && !existing.has(toServerFileUrl(path))) mentions.set(path, filename);
  }
  if (mentions.size === 0) return [];
  assertRuntime();
  const missing = await findMissingPaths([...mentions.keys()], opencodeClient);
  assertRuntime();
  const reserved = new Set(message.attachments.map((attachment) => attachment.filename));
  const files: PromptAttachment[] = [];
  for (const [path, filename] of mentions) {
    if (missing.has(path)) continue;
    if (!isReadOnSendMentionFilename(filename)) {
      files.push({ filename, mime: "text/plain", size: 0, bytes: new Uint8Array(), restoredUrl: toServerFileUrl(path) });
      continue;
    }
    try {
      const response = await runtimeFetch("/api/fs/raw", { query: { path, directory: directory || undefined } });
      if (!response.ok) throw new Error(`Could not read ${filename}`);
      const blob = await response.blob();
      assertRuntime();
      const prepared = await prepareAttachmentFiles(new File([blob], filename), reserved);
      if (!prepared?.length) throw new Error(`Could not prepare ${filename}`);
      for (const { file, mimeType } of prepared) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        assertRuntime();
        files.push({ filename: file.name, mime: mimeType, size: file.size, bytes });
        reserved.add(file.name);
      }
    } catch {
      assertRuntime();
      throw new MentionReadError(t("chat.chatInput.toast.attachNamedFailed", { name: filename }));
    }
  }
  return files;
}
