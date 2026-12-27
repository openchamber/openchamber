import { cleanup } from "nsh";

import { resolveChatDraftIdentity } from "@/components/chat/composer/input/composerDraftIdentity";
import { createChatDraftIdentity, getChatDraftIdentityKey, readChatDraft, workDraftIdOfComposerKey, writeChatDraft, type ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { isMacOS } from "@/lib/utils";
import { eventMatchesShortcut } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { hasUnsyncedSessionDraft, useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { useInputStore } from "@/sync/input-store";
import { readLastActiveSession } from "@/sync/last-session-cache";
import { getAdmissionNavigationRevision, useSessionUIStore } from "@/sync/session-ui-store";

import { typedKey } from "../../lib/typing-keys";
import { getRuntimeKey, isTransientRuntimeKey, subscribeRuntimeEndpointChanged } from "../../state/runtime-switch";
import { dialogOpen } from "../../ui/dialog/open-dialogs";
import { menuOpen } from "../../ui/dropdown-menu/menu-window-dismiss";
import type { PageEvent } from "../../web/page/dom";
import { pageSeam } from "../../web/page/seam";
import { engineStart, type EngineStart } from "../../web/page/start/engine";
import { focusOf, isInDialog, isText, pastedIn, strike, strokeOf, takesText, type Stroke } from "../../web/page/start/strokes";
import { routedSession } from "../web-session-route";
import { composerOnScreen, holdTypedKeys } from "./composer-key-redirect";

const LOOK_EVERY_MS = 50;
const DIALOG_FOCUS_MS = 500;
const DIALOG_MS = 15_000;
const HOMELESS_MS = 10_000;
const GIVE_UP_MS = 60_000;

type DraftPlace = { readonly identity: ChatDraftIdentity; readonly projectId: string | null; readonly targetFolderId?: string; readonly lead: boolean; readonly hasRow: boolean };
export type Place =
  | { readonly kind: "dialog" }
  | { readonly kind: "draft"; readonly draft: number; readonly saves: DraftPlace | null }
  | { readonly kind: "chat"; readonly chat: string | null };
type Typed = { readonly place: Place; readonly stroke: Stroke };
type Homeless = { readonly chat: string | null; readonly draft?: DraftPlace | null; readonly text: string; readonly since: number };

const isSame = (a: Place, b: Place): boolean => {
  if (a.kind === "draft" && b.kind === "draft") return a.draft === b.draft;
  if (a.kind === "chat" && b.kind === "chat") return a.chat === b.chat;
  return a.kind === b.kind;
};

export function textOf(strokes: readonly Stroke[]): string {
  const typed: string[] = [];
  for (const stroke of strokes) {
    if (stroke.key === "Backspace") typed.pop();
    else if (stroke.pasted) typed.push(...stroke.key);
    else if (isText(stroke)) typed.push(stroke.key);
  }
  return typed.join("");
}

function isAppShortcut(event: PageEvent): boolean {
  const { shortcutOverrides } = useUIStore.getState();
  return [...shortcutRegistry.actionIds()].some((action) => {
    const [first] = getEffectiveShortcutCombo(action, shortcutOverrides).trim().split(/\s+/);
    // SAFETY: the page's event is the browser's KeyboardEvent, named by what the page layer reads of it.
    return Boolean(first) && eventMatchesShortcut(event as PageEvent & KeyboardEvent, first);
  });
}

const sessions = () => useSessionUIStore.getState();

const draftPlace = (): DraftPlace | null => {
  const identity = resolveChatDraftIdentity(null);
  const { selectedProjectId, targetFolderId, lead } = sessions().newSessionDraft;
  const { drafts, runtimeKey } = useSessionDraftsStore.getState();
  const id = identity && workDraftIdOfComposerKey(identity.sessionId);
  const hasRow = runtimeKey === identity?.runtimeKey && drafts.some((row) => row.id === id);
  return identity && { identity, projectId: selectedProjectId ?? null, targetFolderId, lead: lead === true, hasRow };
};

export function createPlaces() {
  let asked = getAdmissionNavigationRevision();
  let known = sessions().newSessionDraft.draftId;
  let own: number | null = null;
  const follow = () => {
    const { open, draftId } = sessions().newSessionDraft;
    const revision = getAdmissionNavigationRevision();
    if (open && draftId !== known && revision !== asked) own = draftId;
    known = draftId;
    asked = revision;
  };
  const stop = useSessionUIStore.subscribe(follow);
  const ownDraft = () => {
    follow();
    const { open, draftId } = sessions().newSessionDraft;
    return open && draftId === own ? draftId : null;
  };
  return {
    stop,
    now(): Place {
      const draft = ownDraft();
      return draft === null ? { kind: "chat", chat: sessions().currentSessionId ?? routedSession() } : { kind: "draft", draft, saves: draftPlace() };
    },
    hasOwn(): boolean {
      follow();
      return own !== null;
    },
    isGone(place: Place): boolean {
      if (place.kind === "dialog") return false;
      const draft = ownDraft();
      if (place.kind === "draft") return draft !== place.draft;
      if (draft !== null) return true;
      return place.chat !== null && (sessions().currentSessionId ?? routedSession()) !== place.chat;
    },
  };
}

function isShown(place: Place): boolean {
  const shows = composerOnScreen()?.shows() ?? null;
  if (shows === null || place.kind === "dialog") return false;
  if (place.kind === "draft") return shows === "draft";
  return place.chat === null || (shows === "session" && sessions().currentSessionId === place.chat);
}

export function saveInChat(chat: string, text: string): boolean {
  return saveAt(createChatDraftIdentity(getRuntimeKey(), sessions().getDirectoryForSession(chat), chat), text);
}

const isComposerDraft = (identity: ChatDraftIdentity): boolean => {
  const shown = resolveChatDraftIdentity(null);
  return shown !== null && getChatDraftIdentityKey(shown) === getChatDraftIdentityKey(identity);
};

export function saveInDraft(draft: DraftPlace | null | undefined, text: string): boolean {
  if (!draft) return false;
  const { identity } = draft;
  if (isComposerDraft(identity)) return false;
  const id = workDraftIdOfComposerKey(identity.sessionId);
  if (!id) return saveAt(identity, text);
  if (!identity.directory) return false;
  if (identity.runtimeKey === getRuntimeKey()) {
    addToPendingRestore(getChatDraftIdentityKey(identity), text);
    return saveInRow(draft, id, identity.directory, text);
  }
  if (isTransientRuntimeKey(identity.runtimeKey)) return false;
  saveAt(identity, text);
  saveOnReturn(draft, id, identity.directory, text);
  return true;
}

const waitingTexts = new Map<string, { readonly typed: string; readonly kept: string }>();

function saveOnReturn(draft: DraftPlace, id: string, directory: string, text: string): void {
  const { identity, hasRow } = draft;
  const key = getChatDraftIdentityKey(identity);
  const waiting = waitingTexts.get(key);
  waitingTexts.set(key, { typed: (waiting?.typed ?? "") + text, kept: readChatDraft(identity).text });
  addToPendingRestore(key, text);
  if (waiting) return;
  const isBack = () => identity.runtimeKey === getRuntimeKey();
  const finish = () => {
    if (!isBack()) return;
    stop();
    const mine = waitingTexts.get(key);
    waitingTexts.delete(key);
    const isOpen = isComposerDraft(identity);
    if (!mine || readChatDraft(identity).text !== mine.kept) return;
    saveInRow(draft, id, directory, mine.typed, true);
    const { text } = readChatDraft(identity);
    if (isOpen && text !== mine.kept) composerOnScreen()?.replaces(mine.kept, text);
  };
  const stop = hasRow
    ? useSessionDraftsStore.subscribe(({ runtimeKey, drafts }) => {
      if (runtimeKey === identity.runtimeKey && isBack() && drafts.some((row) => row.id === id) && !hasUnsyncedSessionDraft(id)) finish();
    })
    : subscribeRuntimeEndpointChanged(() => {
      if (isBack()) void useSessionDraftsStore.getState().load().then(finish);
    });
}

function addToPendingRestore(key: string, text: string): void {
  const { pendingComposerRestore: restore } = useInputStore.getState();
  if (!restore || getChatDraftIdentityKey(restore.target) !== key) return;
  useInputStore.setState({ pendingComposerRestore: { ...restore, text: restore.text + text } });
}

const lastSaves = new Map<string, { readonly over: string | undefined; readonly text: string }>();

function saveInRow({ identity, hasRow: _hasRow, ...place }: DraftPlace, id: string, directory: string, text: string, isInDraft = false): boolean {
  const { drafts, runtimeKey, save } = useSessionDraftsStore.getState();
  const row = runtimeKey === identity.runtimeKey ? drafts.find((known) => known.id === id) : undefined;
  const saved = readChatDraft(identity);
  const key = getChatDraftIdentityKey(identity);
  const last = lastSaves.get(key);
  const before = last && last.over === row?.text ? last.text : row?.text;
  const whole = before === undefined ? saved.text + (isInDraft ? "" : text) : before + text;
  const mentions = [...new Set([...saved.confirmedMentions, ...(row?.mentions ?? [])])].filter((mention) => whole.includes(`@${mention}`));
  lastSaves.set(key, { over: row?.text, text: whole });
  writeChatDraft(identity, whole, mentions);
  void save(id, { ...place, directory, text: whole, mentions, attachments: [] }).catch(() => undefined);
  return true;
}

function saveAt(identity: ChatDraftIdentity | null, text: string): boolean {
  if (!identity) return false;
  const saved = readChatDraft(identity);
  writeChatDraft(identity, saved.text + text, saved.confirmedMentions);
  return true;
}

const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph"]);

const STARTED: Pick<EngineStart, "waiting" | "whenReady" | "claim" | "keep"> = {
  waiting: () => false,
  whenReady: (run) => run(),
  claim: () => undefined,
  keep: (typed) => typed(false),
};

export function keepTypedAhead(dialogAsked: () => boolean): void {
  const start = engineStart() ?? STARTED;
  const seam = pageSeam();
  if (!seam) return;
  const document = seam.root.ownerDocument;
  const page = document.defaultView;
  const apple = isMacOS();
  const places = createPlaces();
  let stopped = false;
  let queue: Typed[] = [];
  let homeless: Homeless[] = [];
  let hasText = false;
  let readyAt = 0;
  let dialogFocusedAt = 0;
  let composerTyped = false;
  let striking = false;
  let endsChord = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const adrift = () => document.activeElement === document.body;
  const typesOn = () => composerTyped && adrift();
  const isComposer = (target: ReturnType<typeof focusOf>): target is NonNullable<typeof target> => takesText(target) && target.matches("[contenteditable]") && !isInDialog(target);

  const placeNow = (): Place | null => {
    if (dialogAsked()) return { kind: "dialog" };
    return isChatCoveredByPage(useUIStore.getState()) ? null : places.now();
  };

  const settle = (last: boolean) => {
    homeless = homeless.filter(({ chat, draft, text, since }) => {
      if (saveInDraft(draft, text)) return false;
      if (chat !== null && saveInChat(chat, text)) return false;
      const composer = composerOnScreen();
      const missing = chat !== null && !last && Date.now() - since < HOMELESS_MS;
      if (missing || !composer?.shows()) return true;
      composer.add(text);
      return false;
    });
  };

  const nextRun = () => {
    const { place } = queue[0];
    const end = queue.findIndex((typed) => !isSame(typed.place, place));
    return queue.slice(0, end < 0 ? queue.length : end).map(({ stroke }) => stroke);
  };

  const type = (field: NonNullable<ReturnType<typeof focusOf>>, strokes: readonly Stroke[]) => {
    let wrote = false;
    for (const stroke of strokes) {
      if (wrote && !isText(stroke)) return;
      queue.shift();
      striking = true;
      try { strike(page, field, stroke); } finally { striking = false; }
      wrote = true;
      if (!isText(stroke) || focusOf({ document }) !== field) return;
    }
  };

  const deliver = (): void => {
    const { place } = queue[0];
    const run = nextRun();
    const drop = () => { queue = queue.slice(run.length); };
    const age = Date.now() - readyAt;
    const focus = focusOf({ document });
    if (place.kind === "dialog") {
      if (!dialogAsked() || age > DIALOG_MS) return drop();
      if (!focus || !isInDialog(focus)) return;
      dialogFocusedAt ||= Date.now();
      if (takesText(focus)) type(focus, run);
      else if (run[0].key === "Escape") type(focus, run.slice(0, 1));
      else if (Date.now() - dialogFocusedAt > DIALOG_FOCUS_MS) drop();
      return;
    }
    if (places.isGone(place)) {
      const text = textOf(run);
      if (text) homeless.push({ chat: place.kind === "chat" ? place.chat : null, draft: place.kind === "draft" ? place.saves : null, text, since: Date.now() });
      return drop();
    }
    if (!isShown(place)) return;
    if (!composerTyped && !isText(run[0]) || run[0].key === "Escape") { queue.shift(); return; }
    const writes = isComposer(focus);
    if (dialogAsked() || dialogOpen() || menuOpen() || (takesText(focus) && !writes)) {
      const text = textOf(run);
      if (text) composerOnScreen()?.add(text);
      return drop();
    }
    if (writes) {
      composerTyped = true;
      type(focus, run);
    } else composerOnScreen()?.takes(typedKey("x", false));
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    places.stop();
    release();
    page.removeEventListener("keydown", queueBehind, true);
    page.removeEventListener("keydown", pressed);
    page.removeEventListener("paste", pasted);
  };
  const look = () => {
    const from = queue.length;
    if (from) deliver();
    const last = Date.now() - readyAt > GIVE_UP_MS;
    if (last) {
      const text = textOf(queue.filter(({ place }) => place.kind !== "dialog").map(({ stroke }) => stroke));
      if (text) homeless.push({ chat: null, text, since: readyAt });
      queue = [];
    }
    settle(last);
    const place = placeNow();
    const opensLastChat = place?.kind === "chat" && place.chat === null && Date.now() - readyAt < HOMELESS_MS && readLastActiveSession(getRuntimeKey()) !== null;
    if (last || (!opensLastChat && !queue.length && !from && !homeless.length && place !== null && isShown(place))) stop();
  };

  const keep = (stroke: Stroke, event: PageEvent) => {
    const place = placeNow();
    if (start.waiting()) {
      start.keep((moved) => {
        if (stopped) return;
        const at = moved ? placeNow() : place;
        if (at) queue.push({ place: at, stroke });
      }, stroke.pasted || stroke.key === "Escape" ? undefined : event);
    } else if (place && (queue.length || !isShown(place) || adrift())) queue.push({ place, stroke });
    else return;
    if (isText(stroke)) {
      hasText = true;
      if (!adrift() && !isComposer(focusOf({ document }))) document.activeElement?.blur();
    }
    if (hasText || typesOn()) event.preventDefault();
  };
  const isLost = (event: PageEvent, stroke: Stroke) => isText(stroke) && adrift() && (stroke.pasted === true || (!event.altKey && !endsChord && !isAppShortcut(event)));
  const isTakenElsewhere = (event: PageEvent, stroke: Stroke) => (event.defaultPrevented && !isLost(event, stroke))
    || (takesText(event.composedPath()[0] ?? null) && !adrift())
    || (!dialogAsked() && (dialogOpen() || menuOpen()));
  const queueBehind = (event: PageEvent) => {
    if (striking || !queue.length || start.waiting() || dialogAsked() || dialogOpen() || menuOpen()) return;
    const place = placeNow();
    const stroke = strokeOf(event, apple);
    if (!stroke || !place || !isShown(place) || !isComposer(event.composedPath()[0] ?? null)) return;
    queue.push({ place, stroke });
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const pressed = (event: PageEvent) => {
    if (striking) return;
    handle(event);
    if (!MODIFIERS.has(event.key)) endsChord = event.defaultPrevented && (event.ctrlKey || event.metaKey);
  };
  const handle = (event: PageEvent) => {
    if (start.waiting() && !strokeOf(event, apple) && isAppShortcut(event)) {
      if (event.repeat) event.preventDefault();
      else start.claim(event);
      return;
    }
    const stroke = strokeOf(event, apple);
    if (stroke && isText(stroke) && isComposer(event.composedPath()[0] ?? null)) composerTyped = true;
    if (!stroke || isTakenElsewhere(event, stroke) || (stroke.key === " " && !hasText && !typesOn())) return;
    keep(stroke, event);
  };
  const pasted = (event: PageEvent) => {
    const stroke = striking ? null : pastedIn(event);
    if (stroke && !isTakenElsewhere(event, stroke)) keep(stroke, event);
  };

  page.addEventListener("keydown", queueBehind, true);
  page.addEventListener("keydown", pressed);
  page.addEventListener("paste", pasted);
  const release = holdTypedKeys(() => {
    const place = placeNow();
    return queue.length > 0 || (place !== null && !isShown(place));
  });
  start.whenReady(() => {
    if (stopped) return;
    readyAt = Date.now();
    timer = setInterval(look, LOOK_EVERY_MS);
  });
  cleanup(stop);
}
