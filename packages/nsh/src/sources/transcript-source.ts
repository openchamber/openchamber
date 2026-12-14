import { platform } from "nsh";
import { Transcript, type MessageShell, type SessionShell, type TranscriptChange } from "openchamber-native";

import type { Attachment } from "../ui/composer/attachments";

export type TranscriptMessage = { text: string; attachments: Attachment[] };

export interface TranscriptSource {
  open(): SessionShell;
  messages(): MessageShell[];
  subscribe(listener: (changes: TranscriptChange[]) => void): () => void;
  send(session: string, message: TranscriptMessage): Promise<void>;
}

let warnedWebDir = false;

/** A page cannot read a folder from disk: there `dir` gives way to the bundled fixtures, with one warning. */
function fixtureDir(dir: string | undefined): string | undefined {
  if (dir === undefined || platform.os !== "web") return dir;
  if (!warnedWebDir) console.warn(`fixtures: a browser cannot read ${dir} from disk; replaying the bundled transcript-small`);
  warnedWebDir = true;
  return undefined;
}

export function fixtureSource(options: { dir?: string; speed?: number } = {}): TranscriptSource {
  const dir = fixtureDir(options.dir);
  return {
    open: () => Transcript.openFixture(dir),
    messages: () => Transcript.messages(),
    subscribe: (listener) => Transcript.subscribe(listener),
    send: () => {
      Transcript.startStream(dir, options.speed);
      return Promise.resolve();
    },
  };
}
