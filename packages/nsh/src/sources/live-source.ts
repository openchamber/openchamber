import { Data, Transcript } from "openchamber-native";
import type { PromptAttachment } from "openchamber-native";

import type { Attachment } from "../ui/composer/attachments";
import type { TranscriptSource } from "./transcript-source";

async function promptAttachment(attachment: Attachment): Promise<PromptAttachment> {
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
      mime: attachment.mimeType,
      size: attachment.size,
      bytes: await attachment.file.bytes(),
    };
  }
  throw new Error(`${attachment.filename} has no bytes`);
}

export function liveSource(): TranscriptSource {
  return {
    open: () => Transcript.openLive(),
    messages: () => Transcript.messages(),
    subscribe: (listener) => Transcript.subscribe(listener),
    send: async (session, message) => {
      const attachments = await Promise.all(message.attachments.map(promptAttachment));
      await Data.prompt(session, message.text, attachments);
    },
  };
}
