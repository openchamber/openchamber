import { effect, untracked, type Accessor } from "nsh";

import { withMissingCitations } from "@/lib/attachmentIdentity";
import { getChatDraftIdentityKey, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";

import type { Attachment } from "../../ui/composer/attachments";
import { restoredFiles } from "./queued-files";
import type { RestoredFile } from "./stop-take-back";

type ReturnedPrompt = { identity: ChatDraftIdentity; text: string; files: readonly RestoredFile[] };

type Composer = {
  shown: Accessor<ChatDraftIdentity | null>;
  recover: (identity: ChatDraftIdentity, text: string, confirmedMentions: string[], attachments: Attachment[]) => void;
  focus: () => void;
};

const composers = new Set<Composer>();
let returned: ReturnedPrompt[] = [];

const deliver = () => untracked(() => {
  const [first] = composers;
  if (!first) return;
  const prompts = returned;
  returned = [];
  for (const { identity, text, files } of prompts) {
    const key = getChatDraftIdentityKey(identity);
    const owner = [...composers].find((composer) => {
      const shown = composer.shown();
      return shown !== null && getChatDraftIdentityKey(shown) === key;
    });
    const attachments = restoredFiles(files);
    (owner ?? first).recover(identity, withMissingCitations(text, attachments), [], attachments);
    if (owner) setTimeout(owner.focus, 0);
  }
});

export function returnPrompt(identity: ChatDraftIdentity, text: string, files: readonly RestoredFile[]): void {
  returned.push({ identity, text, files });
  deliver();
}

export function useReturnedPrompts(composer: Composer): void {
  effect(() => {
    composers.add(composer);
    deliver();
    return () => { composers.delete(composer); };
  });
}
