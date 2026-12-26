import { signal, type Accessor } from "nsh";
import { Data, Transcript } from "openchamber-native";
import type { PromptAttachment } from "openchamber-native";

import type { Attachment } from "../ui/composer/attachments";
import type { TranscriptSource } from "./transcript-source";
import type { Picks } from "../testbuild/choices";

export async function promptAttachment(attachment: Attachment): Promise<PromptAttachment> {
  if (attachment.restoredFile) {
    return {
      filename: attachment.restoredFile.filename,
      mime: attachment.mimeType,
      size: attachment.size,
      bytes: new Uint8Array(),
      restoredUrl: attachment.restoredFile.url,
    };
  }
  if (attachment.text !== undefined) {
    return {
      filename: attachment.filename,
      mime: "text/plain",
      size: attachment.text.length,
      bytes: new TextEncoder().encode(attachment.text),
    };
  }
  if (attachment.file) {
    return {
      filename: attachment.filename,
      mime: attachment.saveOnSend ? "application/octet-stream" : attachment.mimeType,
      size: attachment.size,
      bytes: await attachment.file.bytes(),
    };
  }
  throw new Error(`${attachment.filename} has no bytes`);
}

const opened = signal<{ session: string } | null>(null);
export const openedTranscript: Accessor<{ session: string } | null> = opened;

export function liveSource(picks?: () => Picks): TranscriptSource {
  return {
    open: () => {
      const shell = Transcript.openLive();
      Transcript.refreshKept();
      opened.set({ session: shell.id });
      return shell;
    },
    messages: () => Transcript.messages(),
    busy: () => Transcript.busy(),
    promptTexts: () => Transcript.promptTexts(),
    subscribe: (listener) => Transcript.subscribe(listener),
    send: async (session, message) => {
      const attachments = await Promise.all(message.attachments.map(promptAttachment));
      const chosen = picks?.();
      await Data.prompt(session, message.text, attachments, chosen?.agent ?? null, chosen?.model ?? null, chosen?.variant ?? null);
    },
  };
}
