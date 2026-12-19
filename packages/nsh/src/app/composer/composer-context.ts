import { readLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { composerReferenceKey, withComposerReferences, type ComposerReference } from "@/components/chat/composer/composerReferences";
import { referencesLinkedIn } from "@/components/chat/composer/referenceLinks";
import { openedPageAgentText } from "@/components/chat/sharePages/received/pageText";
import { fetchReceivedPage } from "@/lib/received-pages/api";
import { createChatDraftIdentity, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { contextPayloadFromDraft, createContextPart, type ContextPart } from "@/lib/messages/contextParts";
import type { SyntheticContextInput } from "@/lib/opencode/client";
import { ascendingId } from "@/lib/opencode/ids";
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";

import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";

export type ComposerContext = {
  parts: readonly ContextPart[];
  runtimeKey: string;
  idOf: (index: number) => string;
  delivered: (id: string) => void;
  restore: (to?: InlineCommentDraftTarget | null, needsContent?: boolean) => void;
};

export type ContextItem = SyntheticContextInput & { id: string };

function referencePart(reference: ComposerReference): ContextPart[] {
  if (reference.kind === "shared-page") {
    const { kind, receivedId, host, title, opened, contextText } = reference;
    return [createContextPart({ kind, receivedId, host, title: title ?? "", opened }, contextText)];
  }
  if (reference.kind !== "guest") return [];
  return [createContextPart({
    kind: reference.thread === "pull" ? "guest-pr" : "guest-issue",
    providerId: reference.providerId,
    id: reference.id,
    title: reference.title,
    url: reference.url,
    data: reference.data,
  }, reference.contextText)];
}

export function takeComposerContext(target: InlineCommentDraftTarget | null, referenceTarget?: ChatDraftIdentity | null, text = ""): ComposerContext {
  const runtimeKey = getRuntimeKey();
  const drafts = target ? useInlineCommentDraftStore.getState().consumeDrafts(target) : [];
  const references = readLinkedReferences(referenceTarget ?? null);
  const linkedGuests = new Set(referencesLinkedIn(text, references.filter((reference) => reference.kind === "guest")).map(composerReferenceKey));
  const attached = references.filter((reference) => reference.kind === "shared-page" || linkedGuests.has(composerReferenceKey(reference)));
  if (attached.length) {
    const sent = new Set(attached);
    useLinkedReferenceDrafts.getState().set(references.filter((reference) => !sent.has(reference)), referenceTarget ?? null);
  }
  const accepted = new Set<number>();
  let restored = false;
  const ids: string[] = [];
  const idOf = (index: number) => (ids[index] ??= ascendingId("msg"));
  return {
    parts: [
      ...drafts.map((draft) => createContextPart(contextPayloadFromDraft(draft))),
      ...attached.flatMap(referencePart),
    ],
    runtimeKey,
    idOf,
    delivered: (id) => {
      const index = ids.indexOf(id);
      if (index >= 0) accepted.add(index);
    },
    restore: (to, needsContent) => {
      const destination = to ?? target;
      if (restored) return;
      restored = true;
      if (attached.length && referenceTarget) {
        const pageTarget = to ? createChatDraftIdentity(runtimeKey, to.directory, to.sessionKey) : referenceTarget;
        const unsent = attached.filter((_, index) => !accepted.has(drafts.length + index));
        const pending = readLinkedReferences(pageTarget);
        const retry = unsent.length === 0 && needsContent ? attached.filter((reference) => (
          reference.kind === "shared-page" ? !pending.some(({ kind }) => kind === "shared-page")
            : !pending.some((item) => composerReferenceKey(item) === composerReferenceKey(reference))
        )) : unsent;
        if (retry.length) useLinkedReferenceDrafts.getState().set(withComposerReferences(pending, retry), pageTarget);
      }
      if (!destination) return;
      const store = useInlineCommentDraftStore.getState();
      const remaining = drafts.filter((_, index) => !accepted.has(index));
      const hasLaterComments = runtimeKey === getRuntimeKey() && store.hasDrafts(destination);
      const retry = remaining.length === 0 && needsContent && !hasLaterComments ? drafts : remaining;
      if (retry.length === 0) return;
      store.restoreDrafts(
        { ...destination, runtimeKey },
        retry.map((draft) => (draft.sessionKey === destination.sessionKey ? draft : { ...draft, sessionKey: destination.sessionKey })),
      );
    },
  };
}

export async function contextItems(context: ComposerContext): Promise<ContextItem[]> {
  const sameRuntime = captureRuntimeInstance();
  const items: ContextItem[] = [];
  for (const [index, taken] of context.parts.entries()) {
    let part = taken;
    const payload = part.metadata.openchamberContext;
    if (payload.kind === "shared-page" && payload.receivedId && !payload.opened) {
      if (getRuntimeKey() !== context.runtimeKey) throw new Error("Runtime changed before sending");
      const page = await fetchReceivedPage(payload.receivedId);
      if (!sameRuntime()) throw new Error("Runtime changed before sending");
      if (page.opened) part = createContextPart({ ...payload, title: page.title ?? payload.title, opened: true }, openedPageAgentText(page, null));
    }
    if (part.text.trim()) items.push({ id: context.idOf(index), text: part.text, metadata: part.metadata });
  }
  return items;
}

export function moveComposerContext(from: InlineCommentDraftTarget | null, to: InlineCommentDraftTarget, runtimeKey: string): void {
  if (!from || runtimeKey !== getRuntimeKey()) return;
  const store = useInlineCommentDraftStore.getState();
  for (const draft of store.consumeDrafts(from)) {
    store.addDraft({ ...to, runtimeKey }, draft, { written: true });
  }
}
