import { effect, platform, signal, untracked, UrlScheme, type Accessor } from "nsh";
import { Data } from "openchamber-native";

import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client";
import { isLocationNotFoundError } from "@/lib/opencode/location-errors";
import { isSessionOpenRedirect, openSession, openSessionLink } from "@/lib/router/openSessionFromRoute";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { getFallbackProjectDirectory } from "@/stores/config/projectDefaults";
import { parseRoute } from "@/lib/router/parseRoute";

import { ensureGlobalSessionsLoaded, resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { loadBlocksOfFirstHistory } from "./chat/page-load-blocks";
import { createRoutedSessionCheck } from "./routed-session-check";
import { status, transcript as live } from "../sources/desktop-data";
import { useSessionUIStore } from "@/sync/session-ui-store";


const addressOf = (url: string | null | undefined) => url && URL.canParse(url) ? new URL(url) : null;

export const routedSession = (): string | null => {
  const address = platform.os === "web" ? addressOf(UrlScheme.url()) : null;
  return address && parseRoute(address.searchParams).sessionId;
};

export function hasWebSessionRoute(): boolean {
  return routedSession() !== null;
}

const readAhead = signal<string | null>(null);
export const sessionReadAhead: Accessor<string | null> = readAhead;

export function readRoutedSessionAhead(): void {
  const id = routedSession();
  if (!id) return;
  readAhead.set(id);
  loadBlocksOfFirstHistory(id);
  Data.openSession(id);
}

export function claimSessionReadAhead(id: string, directory: string | null): void {
  const ahead = untracked(readAhead);
  if (!ahead) return;
  readAhead.set(null);
  const opened = untracked(live);
  const elsewhere = directory !== null && directory !== untracked(status).project;
  if (ahead === id && opened.session === id && (opened.failed || elsewhere)) Data.openSession(id);
}

export function watchWebSessionRoute(selectionCovered?: Accessor<boolean>, onMissing?: () => void) {
  if (platform.os !== "web") return;
  let pendingSelection: { sessionId: string | null; history: "push" | "replace" } | null = null;
  const openAddress = (url: string | null | undefined, restoreDraft = false) => {
    const address = addressOf(url);
    if (!address) return false;
    pendingSelection = null;
    const { sessionId, messageId } = parseRoute(address.searchParams);
    if (sessionId) {
      void openSessionLink(sessionId, messageId);
      return true;
    }
    if (restoreDraft) {
      const state = useSessionUIStore.getState();
      if (!state.newSessionDraft.open) state.openNewSessionDraft();
    }
    return false;
  };
  const writeSelection = (sessionId: string | null, history: "push" | "replace") => {
    const address = addressOf(UrlScheme.url());
    if (!address || parseRoute(address.searchParams).sessionId === sessionId) return;
    if (sessionId) address.searchParams.set("session", sessionId);
    else address.searchParams.delete("session");
    address.searchParams.delete("message");
    UrlScheme.setUrl(address.href, { history });
  };
  if (selectionCovered) effect(() => {
    if (selectionCovered() || !pendingSelection) return;
    const { sessionId, history } = pendingSelection;
    pendingSelection = null;
    untracked(() => writeSelection(sessionId, history));
  });
  const stopChange = UrlScheme.on("change", ({ url, reason }) => {
    openAddress(url, reason === "back" || reason === "forward");
  });
  const stopOpen = UrlScheme.on("open", ({ url }) => { openAddress(url); });
  const stopSelection = useSessionUIStore.subscribe((state, last) => {
    if (state.currentSessionId === last.currentSessionId) return;
    const history = isSessionOpenRedirect() ? "replace" : "push";
    if (selectionCovered && untracked(selectionCovered)) {
      pendingSelection = { sessionId: state.currentSessionId, history };
    } else {
      pendingSelection = null;
      writeSelection(state.currentSessionId, history);
    }
  });
  let mounted = true;
  let routeTimer: ReturnType<typeof setTimeout> | null = null;
  // The route is read once at mount, but on a cold boot the session store is still filling: the open
  // lands on nothing and the app sits on its home screen until something else selects a session (a
  // click, or the last-session restore seconds later). Re-read the route and retry until the session it
  // names is the open one, then stop; a URL without a session keeps the old behaviour.
  // A deep link carries only the session id. NSH resolves the session's directory from the sessions
  // list, and the transcript cannot start before that answers (the chat column keeps the empty draft
  // meanwhile); React paints from the session's own messages fetch and never waits for the list. So
  // after the first try, open the session with the best directory at hand (the one this app already has
  // for it, else the open project) — the list later corrects it if the session lives elsewhere.
  const bestDirectory = (sessionId: string): string | null => {
    const known = useSessionUIStore.getState().getDirectoryForSession(sessionId);
    if (known) return known;
    const project = status().project;
    if (project) return project;
    return getFallbackProjectDirectory();
  };
  let triesLeft = 300; // a fast burst for the first 12 s, then a slow tail for a minute
  const routeCheck = createRoutedSessionCheck({
    read: async (sessionId) => resolveGlobalSessionDirectory(await opencodeClient.getSessionUnscoped(sessionId)),
    isNotFound: (error) => isOpencodeNotFound(error) && !isLocationNotFoundError(error),
    loadList: async () => {
      await ensureGlobalSessionsLoaded();
      const list = useGlobalSessionsStore.getState();
      return list.hasLoaded && list.status !== "error";
    },
    listedDirectory: (sessionId) => {
      const session = useGlobalSessionsStore.getState().entityById.get(sessionId);
      return session && resolveGlobalSessionDirectory(session);
    },
    captureServer: captureRuntimeInstance,
  }, (sessionId, answer) => {
    if (!mounted || answer.state === "failed" || routeTimer === null || routedSession() !== sessionId) return;
    clearTimeout(routeTimer);
    routeTimer = null;
    if (answer.state === "exists") {
      syncRoute();
      return;
    }
    const state = useSessionUIStore.getState();
    if (state.currentSessionId !== null && state.currentSessionId !== sessionId) return;
    if (!state.newSessionDraft?.open) state.openNewSessionDraft({ automatic: true });
    writeSelection(null, "replace");
    onMissing?.();
  });
  const syncRoute = () => {
    routeTimer = null;
    if (!mounted) return;
    const address = addressOf(UrlScheme.url());
    const routed = address ? parseRoute(address.searchParams).sessionId : null;
    if (!routed) {
      if (!openAddress(UrlScheme.url())) writeSelection(useSessionUIStore.getState().currentSessionId, "replace");
      return;
    }
    // Done only when the routed session is open *and* its directory is known: until then the chat
    // column still shows the empty draft, which is the home screen seen for the first seconds.
    const now = useSessionUIStore.getState();
    if (now.currentSessionId === routed && now.currentSessionDirectory) return;
    const used = 300 - triesLeft;
    if (used === 0) openAddress(UrlScheme.url());
    const known = now.getDirectoryForSession(routed);
    const check = known ? null : routeCheck.of(routed);
    const found = check?.answer?.state === "exists" ? check.answer.directory : null;
    const hint = known ?? found ?? (used >= 2 && (check?.mayGuess || check?.answer) ? bestDirectory(routed) : null);
    if (used > 0 && hint) void openSession(routed, { directory: hint });
    if (triesLeft <= 0) return;
    triesLeft -= 1;
    routeTimer = setTimeout(syncRoute, triesLeft >= 200 ? 120 : 400);
  };
  queueMicrotask(syncRoute);
  return () => {
    mounted = false;
    routeCheck.stop();
    if (routeTimer !== null) { clearTimeout(routeTimer); routeTimer = null; }
    stopChange();
    stopOpen();
    stopSelection();
  };
}
