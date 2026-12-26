import { cleanup, effect, host, platform, signal, untracked, UrlScheme } from "nsh";
import type { Accessor } from "nsh";
import { WebContextWindow } from "openchamber-native";
import { z } from "zod";

import { focusChatInput, setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";
import { withComposerReferences, type ComposerReference } from "@/components/chat/composer/composerReferences";
import { readLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { parseBrowserControlEvent } from "@/lib/browser/controlEvents";
import { deliverOwnerOpenchamberControlEvent, observeOpenchamberControlStream } from "@/lib/ownerControlStream";
import { carryShownSurfaces, contextPanelsSchema, contextWindowRecordSchema, panelWindowPlacement, sizesSchema } from "@/lib/contextWindow/layoutState";
import { isWindowId } from "@/lib/contextWindow/role";
import { ROUTED_CONTEXT_ACTIONS, setContextActionForwarder } from "@/lib/contextWindow/routing";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useUIStore } from "@/stores/useUIStore";
import { getInlineCommentDraftKey, migratePersistedDrafts, persistedDraftEnvelopeSchema, useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { generateUuid } from "@/lib/uuid";

import { t } from "../lib/i18n";
import { getRuntimeKey } from "../state/runtime-switch";
import { toast } from "../ui/toast";

export function webContextWindowOwner(): string | null {
  if (platform.os !== "web") return null;
  const url = UrlScheme.url();
  const owner = url && URL.canParse(url) ? new URL(url).searchParams.get("contextWindow") : null;
  return isWindowId(owner) ? owner : null;
}

const layout = z.object({
  contextPanelByDirectory: contextPanelsSchema,
  contextZoneSizes: sizesSchema,
  contextSurfaceZones: z.unknown().transform((placement) => contextWindowRecordSchema.parse({ placement, sizes: {}, panels: {} }).placement),
});
const follow = z.object({
  runtime: z.string(),
  directory: z.string().nullable(),
  sessionDirectory: z.string().nullable(),
  sessionId: z.string().nullable(),
  draft: z.object({
    draftId: z.number(),
    open: z.boolean(),
    target: z.enum(["project", "chat"]),
    directoryOverride: z.string().nullable(),
    parentID: z.string().nullable(),
  }).nullable(),
  composerAddress: z.object({
    inline: z.object({ directory: z.string(), sessionKey: z.string() }).nullable(),
    attachments: z.object({ runtimeKey: z.string(), directory: z.string(), sessionId: z.string().nullable() }).nullable(),
  }).nullable(),
});
const message = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hello") }),
  z.object({ kind: z.literal("ready") }),
  z.object({ kind: z.literal("gone") }),
  z.object({ kind: z.literal("returned") }),
  z.object({ kind: z.literal("return") }),
  z.object({ kind: z.literal("init"), layout, follow }),
  z.object({ kind: z.literal("follow"), follow }),
  z.object({ kind: z.literal("layout"), layout }),
  z.object({ kind: z.literal("control-event"), runtime: z.string(), envelope: z.object({ type: z.string(), properties: z.unknown() }) }),
  z.object({ kind: z.literal("action"), name: z.enum(ROUTED_CONTEXT_ACTIONS), args: z.array(z.unknown()) }),
  z.object({ kind: z.literal("focus-composer") }),
  z.object({
    kind: z.literal("add-reference"),
    target: z.object({ runtimeKey: z.string(), directory: z.string(), sessionId: z.string().nullable() }),
    reference: z.object({
      kind: z.literal("shared-page"), shareKey: z.string(), receivedId: z.string().nullable(),
      host: z.string(), title: z.string().nullable(), opened: z.boolean(), contextText: z.string(), link: z.string().optional(),
    }),
  }),
  z.object({
    kind: z.literal("comments"),
    directory: z.string(), sessionKey: z.string(), added: z.array(z.unknown()), removed: z.array(z.string()),
  }),
]);
type Message = z.infer<typeof message>;
type Layout = z.infer<typeof layout>;
type Follow = z.infer<typeof follow>;
const forwardedStreamReady = { type: "openchamber:event-stream-ready", properties: {} };

const ui = useUIStore.getState;
const readLayout = (): Layout => {
  const { contextPanelByDirectory, contextZoneSizes, contextSurfaceZones } = ui();
  return { contextPanelByDirectory, contextZoneSizes, contextSurfaceZones };
};
const post = (value: Message) => WebContextWindow.post(JSON.stringify(value));
let listenerGeneration = 0;
const detached = signal(false);

export const webPanelDetached: Accessor<boolean> = detached;

export function addWebPanelReference(target: ChatDraftIdentity, reference: Extract<ComposerReference, { kind: "shared-page" }>): boolean {
  if (!webContextWindowOwner()) return false;
  post({ kind: "add-reference", target, reference });
  return true;
}

export function createWebContextWindow(directory: () => string | undefined) {
  if (platform.os !== "web" || platform.idiom === "phone" || host.params.layout === "phone" || !WebContextWindow.available()) return null;
  const parent = webContextWindowOwner();
  const owner = parent ?? generateUuid();
  const generation = ++listenerGeneration;
  const revision = signal<Accessor<number> | null>(null);
  const available = () => revision() !== null;
  let disposed = false;
  void WebContextWindow.listen(owner).then((readRevision) => {
    if (listenerGeneration !== generation) return;
    if (disposed) {
      WebContextWindow.stop();
      return;
    }
    revision.set(readRevision);
    if (parent) post({ kind: "hello" });
  }).catch((error) => {
    if (!disposed) console.warn("[context-window] Could not listen for panel messages", error);
  });
  const ready = signal(false);
  let ownerRuntime = "";
  let controlReadyRuntime: string | undefined;
  if (!parent) {
    cleanup(observeOpenchamberControlStream((envelope) => {
      if (parseBrowserControlEvent(envelope)) return;
      const runtime = getRuntimeKey();
      const streamReady = envelope.type === "openchamber:event-stream-ready";
      if (streamReady) controlReadyRuntime = runtime;
      if (!detached() || !ready() || runtime !== ownerRuntime) return;
      // The popup uses the owner's stream, but may not claim its browser control connection.
      post({ kind: "control-event", runtime, envelope: streamReady ? forwardedStreamReady : envelope });
    }));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let panelLayout: Layout | null = null;
  let queued: Extract<Message, { kind: "action" }>[] = [];
  const ownerFollow = (): Follow => {
    const session = useSessionUIStore.getState();
    return {
      runtime: getRuntimeKey(),
      directory: directory() ?? null,
      sessionDirectory: session.currentSessionDirectory,
      sessionId: session.currentSessionId,
      draft: session.newSessionDraft.open ? session.newSessionDraft : null,
      composerAddress: useInputStore.getState().composerAddress,
    };
  };
  const applyFollow = (state: Follow) => {
    if (state.runtime !== getRuntimeKey()) return false;
    useContextWindowStore.setState({ followedDirectory: state.directory });
    const session = useSessionUIStore.getState();
    if (session.currentSessionId !== state.sessionId) session.setCurrentSession(state.sessionId, state.sessionDirectory);
    if (!state.sessionId) {
      useSessionUIStore.setState({ newSessionDraft: { ...session.newSessionDraft, ...state.draft, open: Boolean(state.draft) } });
    }
    useInputStore.getState().setComposerAddress(state.composerAddress);
    return true;
  };
  const settle = () => {
    clearTimeout(timer);
    WebContextWindow.closePopup();
    setContextActionForwarder(null);
    detached.set(false);
    ready.set(false);
    if (panelLayout && getRuntimeKey() === ownerRuntime) {
      useUIStore.setState({
        contextPanelByDirectory: carryShownSurfaces(panelLayout.contextPanelByDirectory, panelLayout.contextSurfaceZones, ui().contextSurfaceZones),
      });
    }
    panelLayout = null;
    const pending = queued;
    queued = [];
    for (const action of pending) {
      if (getRuntimeKey() === ownerRuntime) run(action);
    }
  };
  const run = (action: Extract<Message, { kind: "action" }>) => {
    // The same typed UI store produces this action in the paired page.
    const handler = ui()[action.name] as (...args: unknown[]) => unknown;
    handler(...action.args);
  };
  const receive = (value: Message) => {
    if (parent) {
      if (value.kind === "init" && applyFollow(value.follow)) {
        useUIStore.setState(value.layout);
        ready.set(true);
        post({ kind: "ready" });
      } else if (value.kind === "follow") {
        if (!applyFollow(value.follow)) WebContextWindow.closeSelf();
      } else if (value.kind === "action" && ready()) {
        run(value);
      } else if (value.kind === "control-event" && ready() && value.runtime === getRuntimeKey()) {
        deliverOwnerOpenchamberControlEvent(value.envelope);
      } else if (value.kind === "return" || value.kind === "gone") {
        if (ready()) post({ kind: "layout", layout: readLayout() });
        post({ kind: "returned" });
        WebContextWindow.closeSelf();
      }
      return;
    }
    if (!detached()) return;
    if (value.kind === "hello") {
      const state = readLayout();
      const placement = panelWindowPlacement({});
      post({
        kind: "init",
        layout: panelLayout ?? { ...state, contextSurfaceZones: placement, contextPanelByDirectory: carryShownSurfaces(state.contextPanelByDirectory, state.contextSurfaceZones, placement) },
        follow: ownerFollow(),
      });
    } else if (value.kind === "ready") {
      clearTimeout(timer);
      ready.set(true);
      if (controlReadyRuntime === ownerRuntime) {
        post({ kind: "control-event", runtime: ownerRuntime, envelope: forwardedStreamReady });
      }
      for (const action of queued) post(action);
      queued = [];
    } else if (value.kind === "layout") {
      panelLayout = value.layout;
    } else if (value.kind === "focus-composer") {
      focusChatInput();
    } else if (value.kind === "add-reference" && value.target.runtimeKey === getRuntimeKey()) {
      const references = readLinkedReferences(value.target);
      useLinkedReferenceDrafts.getState().set(withComposerReferences(references, [value.reference]), value.target);
    } else if (value.kind === "comments" && getRuntimeKey() === ownerRuntime) {
      const target = { directory: value.directory, sessionKey: value.sessionKey };
      const key = getInlineCommentDraftKey(ownerRuntime, target.directory, target.sessionKey);
      if (!key) return;
      const { drafts } = migratePersistedDrafts(persistedDraftEnvelopeSchema.safeParse({ drafts: { [key]: value.added } }), 2);
      const comments = useInlineCommentDraftStore.getState();
      for (const id of value.removed) comments.removeDraft(target, id);
      comments.restoreDrafts(target, drafts[key] ?? []);
    } else if (value.kind === "returned") {
      settle();
    } else if (value.kind === "gone") {
      ready.set(false);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!WebContextWindow.popupAlive()) settle();
        else timer = setTimeout(settle, 8_000);
      }, 300);
    }
  };
  effect(() => {
    const readRevision = revision();
    if (!readRevision) return;
    readRevision();
    untracked(() => {
      for (const raw of WebContextWindow.drain()) {
        try {
          const parsed = message.safeParse(JSON.parse(raw));
          if (parsed.success) receive(parsed.data);
        } catch (error) {
          console.warn("[context-window] Could not apply a panel message", error);
        }
      }
    });
  });
  if (parent) {
    const unsubscribe = useUIStore.subscribe((state, before) => {
      if (untracked(ready) && (state.contextPanelByDirectory !== before.contextPanelByDirectory
        || state.contextSurfaceZones !== before.contextSurfaceZones || state.contextZoneSizes !== before.contextZoneSizes)) {
        post({ kind: "layout", layout: readLayout() });
      }
    });
    cleanup(unsubscribe);
    setComposerFocusForwarder(() => {
      WebContextWindow.focusOwner();
      post({ kind: "focus-composer" });
    });
    cleanup(() => setComposerFocusForwarder(null));
    cleanup(useInlineCommentDraftStore.subscribe((state, before) => {
      const target = useInputStore.getState().composerAddress?.inline;
      if (!target || !untracked(ready) || state.drafts === before.drafts) return;
      const key = getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey);
      if (!key) return;
      const previous = before.drafts[key] ?? [];
      const current = state.drafts[key] ?? [];
      const added = current.filter((draft) => !previous.includes(draft));
      const removed = previous.filter((draft) => !current.includes(draft)).map((draft) => draft.id);
      if (added.length || removed.length) post({ kind: "comments", ...target, added, removed });
    }));
  } else {
    effect(() => {
      const runtime = getRuntimeKey();
      directory();
      if (!detached()) return;
      if (runtime !== ownerRuntime) untracked(settle);
      else if (ready()) post({ kind: "follow", follow: untracked(ownerFollow) });
    });
    cleanup(useSessionUIStore.subscribe(() => {
      if (untracked(ready)) post({ kind: "follow", follow: untracked(ownerFollow) });
    }));
  }
  cleanup(() => {
    disposed = true;
    clearTimeout(timer);
    if (!parent) {
      setContextActionForwarder(null);
      WebContextWindow.closePopup();
    }
    if (listenerGeneration === generation) detached.set(false);
    if (listenerGeneration === generation) WebContextWindow.stop();
  });
  return {
    parent,
    available,
    ready,
    detached,
    open: () => {
      if (parent || detached() || !untracked(available)) return;
      ownerRuntime = getRuntimeKey();
      if (!WebContextWindow.open(owner)) {
        toast.error(t("contextPanel.window.blocked"));
        return;
      }
      detached.set(true);
      setContextActionForwarder((name, args) => {
        const action: Extract<Message, { kind: "action" }> = { kind: "action", name, args: [...args] };
        if (untracked(ready)) post(action);
        else queued.push(action);
        return true;
      });
      timer = setTimeout(settle, 45_000);
    },
    show: WebContextWindow.show,
    bringBack: () => {
      if (parent) {
        if (ready()) post({ kind: "layout", layout: readLayout() });
        post({ kind: "returned" });
        WebContextWindow.closeSelf();
      } else {
        post({ kind: "return" });
        clearTimeout(timer);
        timer = setTimeout(settle, 8_000);
      }
    },
  };
}
