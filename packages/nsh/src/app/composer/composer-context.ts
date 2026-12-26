import { readLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { recordLinkedReferences } from "@/components/chat/composer/input/recordLinkedReferences";
import { composerReferenceKey, toContextReference, withComposerReferences, type ComposerReference } from "@/components/chat/composer/composerReferences";
import { referenceLinksInText, referencesLinkedIn, withReferencesFromText } from "@/components/chat/composer/referenceLinks";
import { buildComposerContext } from "@/components/chat/composer/submit/buildOutgoingMessage";
import { openedPageAgentText } from "@/components/chat/sharePages/received/pageText";
import { fetchReceivedPage } from "@/lib/received-pages/api";
import { createChatDraftIdentity, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { contextPayloadFromDraft, createContextPart, type ContextPart } from "@/lib/messages/contextParts";
import type { SyntheticContextInput } from "@/lib/opencode/client";
import { ascendingId } from "@/lib/opencode/ids";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { trackerInstanceOfUrl } from "@/lib/trackers/matchTrackerUrl";
import { postTrackerSessionStarted } from "@/lib/trackers/sessionStatus";
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";

import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { readReferenceLinks } from "./read-reference-links";

export type ComposerContext = {
  parts: readonly ContextPart[];
  runtimeKey: string;
  idOf: (index: number) => string;
  delivered: (id: string) => void;
  recordLinks: (sessionId: string, directory: string, started: boolean) => void;
  restore: (to?: InlineCommentDraftTarget | null, needsContent?: boolean) => void;
};

export type ContextItem = SyntheticContextInput & { id: string };

const referenceParts = (references: readonly ComposerReference[]): ContextPart[] => buildComposerContext({
  inlineComments: [], synthetic: [], references: references.map(toContextReference),
}).flatMap((part) => part.kind === "context" ? [{ text: part.text, metadata: part.metadata }] : []);

export function takeComposerContext(target: InlineCommentDraftTarget | null, referenceTarget?: ChatDraftIdentity | null, text = ""): ComposerContext {
  const runtimeKey = getRuntimeKey();
  const drafts = target ? useInlineCommentDraftStore.getState().consumeDrafts(target) : [];
  const references = readLinkedReferences(referenceTarget ?? null);
  const linked = new Set(referencesLinkedIn(text, references.filter((reference) => reference.kind !== "shared-page")).map(composerReferenceKey));
  const kept = references.filter((reference) => reference.kind === "shared-page" || linked.has(composerReferenceKey(reference)));
  const attached = referenceTarget ? withReferencesFromText(kept, referenceLinksInText(text, readReferenceLinks.all(runtimeKey))) : kept;
  if (kept.length) {
    const sent = new Set(kept);
    useLinkedReferenceDrafts.getState().set(references.filter((reference) => !sent.has(reference)), referenceTarget ?? null);
  }
  const accepted = new Set<number>();
  let restored = false;
  const ids: string[] = [];
  const idOf = (index: number) => (ids[index] ??= ascendingId("msg"));
  return {
    parts: [
      ...drafts.map((draft) => createContextPart(contextPayloadFromDraft(draft))),
      ...referenceParts(attached),
    ],
    runtimeKey,
    idOf,
    delivered: (id) => {
      const index = ids.indexOf(id);
      if (index >= 0) accepted.add(index);
    },
    recordLinks: (sessionId, directory, started) => {
      if (runtimeKey !== getRuntimeKey()) return;
      recordLinkedReferences(sessionId, directory || null, attached);
      if (!started) return;
      for (const reference of attached) {
        if (reference.kind !== "tracker-item") continue;
        void postTrackerSessionStarted(getRegisteredRuntimeAPIs()?.trackers, reference.provider, {
          sessionId, identifier: reference.identifier, instance: reference.instance ?? trackerInstanceOfUrl(reference.url) ?? undefined,
        });
      }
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
