import { isVSCodeRuntime } from "@/lib/desktop";
import type { InstalledGuest } from "@/lib/guests/types";
import { useGuestsStore } from "@/lib/guests/store";
import { useMachineGuestsStore } from "@/lib/guests/machine-store";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client";
import { sessionParentID } from "@/lib/opencode/projection";
import type { ExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import type { ChildStoreManager } from "./child-store";
import { useGlobalSessionStatusStore } from "./global-session-status";

type InvalidBlock = { key: string; errors: string[] };

type PendingReport = {
  sessionID: string;
  directory: string;
  messageID: string;
  text: string;
};

type CatalogModule = {
  extensionBlocksFor: (guests: readonly InstalledGuest[], nodeId: string | null) => ExtensionBlocks;
  NO_EXTENSION_BLOCKS: ExtensionBlocks;
  findInvalid: (text: string, blocks: ExtensionBlocks) => InvalidBlock[];
};

const MAX_REPORT_TEXT_CHARS = 4_000;
const MAX_PENDING_REPORTS = 50;
const MAX_REPORTED_IDS = 1_000;

export function uiBlockRepairReportId(sessionID: string, messageID: string): string {
  let hashA = 5381;
  let hashB = 52711;
  const input = `${sessionID}\u0000${messageID}`;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    hashA = ((hashA << 5) + hashA + code) >>> 0;
    hashB = ((hashB << 5) + hashB + code * 31) >>> 0;
  }
  return `msg_uibr_${hashA.toString(36)}${hashB.toString(36)}`;
}

function uiBlockRepairText(blocks: readonly InvalidBlock[]): string {
  const lines = blocks.map((block) => `- ${block.errors.join("; ")}`);
  const body = [
    "OpenChamber could not draw one or more UI blocks in your previous reply, so the user saw the parser errors and the folded source instead of the block:",
    "",
    ...lines,
    "",
    "If the user refers to that reply or continues UI work, redraw the corrected block in a new reply. This note is recorded context only; it did not interrupt your previous reply.",
  ].join("\n");
  return body.length <= MAX_REPORT_TEXT_CHARS ? body : `${body.slice(0, MAX_REPORT_TEXT_CHARS - 1)}…`;
}

function resolveCatalog(directory: string, module: CatalogModule): ExtensionBlocks | null {
  if (isVSCodeRuntime()) return module.NO_EXTENSION_BLOCKS;
  const nodeId = nodeIdOfLocation(directory);
  if (nodeId) {
    const guests = useMachineGuestsStore.getState().byNode.get(nodeId)?.guests;
    return guests ? module.extensionBlocksFor(guests, nodeId) : null;
  }
  const { status, guests } = useGuestsStore.getState();
  if (status !== "ready" && status !== "unsupported") return null;
  return module.extensionBlocksFor(guests, null);
}

let catalogModule: Promise<CatalogModule> | null = null;

function loadCatalogModule(): Promise<CatalogModule> {
  catalogModule ??= Promise.all([
    import("@/components/chat/uiBlocks/catalog"),
    import("@/components/chat/uiBlocks/replyBlocks"),
    import("@/components/chat/uiBlocks/useExtensionBlocks"),
  ]).then(([catalog, replyBlocks, extensionBlocks]) => ({
    extensionBlocksFor: extensionBlocks.extensionBlocksFor,
    NO_EXTENSION_BLOCKS: catalog.NO_EXTENSION_BLOCKS,
    findInvalid: replyBlocks.findInvalidReplyBlocks,
  })).catch((error) => {
    catalogModule = null;
    throw error;
  });
  return catalogModule;
}

export function flushUiBlockRepairReports(): Promise<void> {
  return activeFlush?.() ?? Promise.resolve();
}

let activeFlush: (() => Promise<void>) | null = null;

export function startUiBlockRepairReports(childStores: ChildStoreManager): () => void {
  const isCurrent = captureRuntimeInstance();
  const reported = new Set<string>();
  const pending = new Map<string, PendingReport>();
  const baselineBySession = new Map<string, string | null>();
  const settleAwaiting = new Set<string>();
  let previousActive: ReadonlySet<string> = useGlobalSessionStatusStore.getState().activeSessionIds;
  let flushPromise: Promise<void> | null = null;

  const rememberReported = (messageID: string): void => {
    reported.add(messageID);
    if (reported.size > MAX_REPORTED_IDS) {
      for (const oldest of reported) {
        reported.delete(oldest);
        if (reported.size <= MAX_REPORTED_IDS / 2) break;
      }
    }
  };

  const flush = (): Promise<void> => {
    flushPromise ??= (async () => {
      try {
        const module = await loadCatalogModule();
        let progressed = true;
        while (progressed && pending.size > 0) {
          progressed = false;
          for (const report of [...pending.values()]) {
            if (!isCurrent()) return;
            const blocks = resolveCatalog(report.directory, module);
            if (!blocks) continue;
            const latestCompleted = latestCompletedMessageId(report);
            if (latestCompleted && latestCompleted !== report.messageID) {
              if (baselineBySession.get(report.sessionID) === latestCompleted) {
                pending.delete(report.messageID);
                progressed = true;
              }
              continue;
            }
            if (useGlobalSessionStatusStore.getState().activeSessionIds.has(report.sessionID)) continue;
            const invalid = module.findInvalid(report.text, blocks);
            if (invalid.length === 0) {
              pending.delete(report.messageID);
              progressed = true;
              continue;
            }
            try {
              await opencodeClient.admitSyntheticNote({
                sessionID: report.sessionID,
                directory: report.directory,
                id: uiBlockRepairReportId(report.sessionID, report.messageID),
                text: uiBlockRepairText(invalid),
                metadata: {
                  source: "openchamber-ui-block-report",
                  messageID: report.messageID,
                  blocks: invalid.map((block) => ({ key: block.key, errors: block.errors })),
                },
              });
              pending.delete(report.messageID);
              progressed = true;
            } catch (error) {
              if (error instanceof OpencodeApiError && error.tag === "LifecycleConflict") {
                pending.delete(report.messageID);
                progressed = true;
              } else {
                console.warn("[ui-block-repair] could not record the report:", error);
              }
            }
          }
        }
      } catch (error) {
        console.warn("[ui-block-repair] could not load the block parser:", error);
      } finally {
        flushPromise = null;
      }
    })();
    return flushPromise;
  };
  activeFlush = flush;

  const latestCompletedMessageId = (report: { sessionID: string; directory: string }): string | null => {
    const store = childStores.getChild(report.directory);
    const messages = store?.getState().message[report.sessionID] ?? [];
    return [...messages].reverse().find((candidate) => candidate.role === "assistant" && candidate.time?.completed)?.id ?? null;
  };

  const resolveSessionStore = (sessionID: string) => {
    const entry = useGlobalSessionStatusStore.getState().statusById.get(sessionID);
    const owned = [...childStores.children.values()]
      .find((candidate) => candidate.getState().session.some((session) => session.id === sessionID));
    const directory = entry?.directory
      ?? useGlobalSessionsStore.getState().entityById.get(sessionID)?.directory
      ?? owned?.getState().project;
    if (!directory) return null;
    const store = owned ?? childStores.getChild(directory);
    if (!store) return null;
    const record = useGlobalSessionsStore.getState().entityById.get(sessionID)
      ?? owned?.getState().session.find((session) => session.id === sessionID);
    return { directory, store, record };
  };

  const stampBaseline = (sessionID: string): void => {
    if (baselineBySession.has(sessionID)) return;
    const resolved = resolveSessionStore(sessionID);
    if (!resolved) return;
    const messages = resolved.store.getState().message[sessionID] ?? [];
    const last = [...messages].reverse().find((candidate) => candidate.role === "assistant" && candidate.time?.completed);
    baselineBySession.set(sessionID, last?.id ?? null);
  };

  const processSettled = (sessionID: string): void => {
    if (!baselineBySession.has(sessionID)) stampBaseline(sessionID);
    const resolved = resolveSessionStore(sessionID);
    if (!resolved) return;
    const { directory, store, record } = resolved;
    if (record && sessionParentID(record)) {
      settleAwaiting.delete(sessionID);
      return;
    }
    const state = store.getState();
    const messages = state.message[sessionID] ?? [];
    const completed = messages.filter((candidate) => candidate.role === "assistant" && candidate.time?.completed);
    const baseline = baselineBySession.get(sessionID) ?? null;
    const baselineIndex = baseline ? completed.findIndex((candidate) => candidate.id === baseline) : -1;
    if (baseline && baselineIndex === -1 && completed.length > 0) {
      baselineBySession.set(sessionID, completed[completed.length - 1].id);
      settleAwaiting.delete(sessionID);
      void flush();
      return;
    }
    const fresh = completed.slice(baselineIndex + 1);
    if (fresh.length === 0) {
      if (completed.length > 0) {
        settleAwaiting.delete(sessionID);
        void flush();
      }
      return;
    }
    for (const message of fresh) {
      baselineBySession.set(sessionID, message.id);
      if (reported.has(message.id)) continue;
      rememberReported(message.id);
      const text = (state.part[message.id] ?? [])
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("");
      if (!text.includes("```")) continue;
      if (pending.size >= MAX_PENDING_REPORTS) {
        const oldest = pending.keys().next().value;
        if (oldest !== undefined) pending.delete(oldest);
      }
      pending.set(message.id, { sessionID, directory, messageID: message.id, text });
    }
    void flush();
  };

  const queueSettled = (sessionID: string): void => {
    settleAwaiting.add(sessionID);
    queueMicrotask(() => {
      if (isCurrent()) processSettled(sessionID);
    });
  };

  const unsubscribeStatus = useGlobalSessionStatusStore.subscribe((state) => {
    const next = state.activeSessionIds;
    if (next === previousActive) return;
    const settled = [...previousActive].filter((sessionID) => !next.has(sessionID));
    for (const sessionID of next) {
      settleAwaiting.delete(sessionID);
      if (!previousActive.has(sessionID)) stampBaseline(sessionID);
    }
    previousActive = next;
    for (const sessionID of settled) queueSettled(sessionID);
  });
  for (const sessionID of previousActive) stampBaseline(sessionID);
  const unsubscribeMessages = childStores.subscribeAllSelected(
    (state) => state.message,
    () => {
      for (const sessionID of useGlobalSessionStatusStore.getState().activeSessionIds) stampBaseline(sessionID);
      for (const sessionID of [...settleAwaiting]) processSettled(sessionID);
    },
  );
  const unsubscribeGuests = useGuestsStore.subscribe(() => { void flush(); });
  const unsubscribeMachineGuests = useMachineGuestsStore.subscribe(() => { void flush(); });

  return () => {
    unsubscribeStatus();
    unsubscribeMessages();
    unsubscribeGuests();
    unsubscribeMachineGuests();
    if (activeFlush === flush) activeFlush = null;
    pending.clear();
  };
}
