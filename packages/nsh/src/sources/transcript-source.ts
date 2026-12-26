import { Transcript, type MessageShell, type PromptText, type SessionShell, type TranscriptChange } from "openchamber-native";

import type { Attachment } from "../ui/composer/attachments";

export type TranscriptMessage = { text: string; attachments: Attachment[] };

export interface TranscriptSource {
  open(): SessionShell;
  messages(): MessageShell[];
  /** The shown prompts' whole texts; the shells carry only a preview. */
  promptTexts?(): PromptText[];
  busy?(): boolean;
  subscribe(listener: (changes: TranscriptChange[]) => void): () => void;
  send(session: string, message: TranscriptMessage): Promise<void>;
}

export function fixtureSource(options: { dir?: string; speed?: number } = {}): TranscriptSource {
  return {
    open: () => {
      const shell = Transcript.openFixture(options.dir);
      Transcript.refreshKept();
      return shell;
    },
    messages: () => Transcript.messages(),
    promptTexts: () => Transcript.promptTexts(),
    subscribe: (listener) => Transcript.subscribe(listener),
    send: () => {
      Transcript.startStream(options.dir, options.speed);
      return Promise.resolve();
    },
  };
}
