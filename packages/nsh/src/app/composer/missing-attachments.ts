import { computed, effect, untracked, type Accessor } from "nsh";

import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { readDraftAttachmentNames, rememberDraftAttachmentNames } from "@/lib/draftAttachmentNames";

export function createMissingAttachments(input: {
  identity: Accessor<ChatDraftIdentity | null>;
  attached: Accessor<readonly string[]>;
  returned: Accessor<string>;
}): Accessor<readonly string[]> {
  effect(() => {
    const identity = input.identity();
    const names = input.attached();
    if (identity) untracked(() => rememberDraftAttachmentNames(identity, names));
  });
  return computed(() => {
    input.returned();
    const identity = input.identity();
    if (!identity) return [];
    const present = new Set(input.attached().map((name) => name.toLowerCase()));
    return readDraftAttachmentNames(identity).filter((name) => !present.has(name.toLowerCase()));
  });
}
