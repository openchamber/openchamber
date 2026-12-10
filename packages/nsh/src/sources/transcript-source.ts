import { Transcript, type MessageShell, type SessionShell, type TranscriptChange } from "openchamber-native";

export interface TranscriptSource {
  open(): SessionShell;
  messages(): MessageShell[];
  subscribe(listener: (changes: TranscriptChange[]) => void): () => void;
  send(text: string): void;
}

export function fixtureSource(options: { dir?: string; speed?: number } = {}): TranscriptSource {
  return {
    open: () => Transcript.openFixture(options.dir),
    messages: () => Transcript.messages(),
    subscribe: (listener) => Transcript.subscribe(listener),
    send: () => Transcript.startStream(options.dir, options.speed),
  };
}
