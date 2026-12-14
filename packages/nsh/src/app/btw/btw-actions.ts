import { Data } from "openchamber-native";
import type { PromptAttachment } from "openchamber-native";

import { BTW_BOUNDARY_INSTRUCTION, buildBtwInFlightNote, btwSessionTitle } from "@/lib/btw";
import { traitsOf } from "@/lib/locations/traits";
import { opencodeClient } from "@/lib/opencode/client";
import type { Metadata, Session } from "@/lib/opencode/model";
import { withBtwSessionLink, withBtwSessionMarker, withoutBtwSessionLink, withoutBtwSessionMarker } from "@/lib/sessionBtwMetadata";
import { useBtwStore } from "@/stores/useBtwStore";
import { useUIStore } from "@/stores/useUIStore";
import { permissionModeForNewSession, withSessionPermissionMode, type PermissionMode } from "@/stores/utils/permissionAutoAccept";
import { ConnectionLostError } from "@/sync/connection-lost-error";
import { patchSessionMetadata } from "@/sync/session-actions";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { status } from "../../sources/desktop-data";
import { getRuntimeKey } from "../../state/runtime-switch";

export type BtwRef = { parentSessionId: string; btwSessionId: string; directory: string };

/** What a send into a btw session goes out with: `model` as `provider/model`, as `Data.prompt` takes it. */
export type BtwPicks = { agent: string | null; model: string | null; variant: string | null };

export type StartBtwInput = {
  parentSessionId: string;
  runtimeKey: string;
  question: string;
  directory: string;
  files: PromptAttachment[];
  picks: BtwPicks;
  /** Comments and quotes taken from the composer, posted ahead of the question as React's context parts. */
  context: readonly { text: string; metadata: Metadata }[];
  /** The mode the question was asked in (React's `pendingBtwPermissionMode`), else the default's. */
  permissionMode?: PermissionMode;
};

const IN_FLIGHT_TAIL_LIMIT = 5;
const CONNECTION_GRACE_MS = 2000;
const CONNECTION_POLL_MS = 100;

type ConnectionState = { state: string; error: string };

/**
 * React's waitForConnectionOrThrow on the native connection: a fork asked for during a short drop
 * waits up to React's 2 s grace for the server, then fails as React's does (ConnectionLostError,
 * "never connected" before the first connection).
 */
export async function waitForConnection(read: () => ConnectionState = status, graceMs = CONNECTION_GRACE_MS): Promise<void> {
  const deadline = Date.now() + graceMs;
  for (;;) {
    const connection = read();
    if (connection.state === "open") return;
    if (Date.now() >= deadline) {
      throw new ConnectionLostError({ reason: connection.error || null, everConnected: connection.state === "down" });
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(CONNECTION_POLL_MS, Math.max(0, deadline - Date.now()))));
  }
}

const assertRuntime = (runtimeKey: string) => {
  if (getRuntimeKey() !== runtimeKey) throw new Error("runtime changed");
};

const splitModel = (model: string | null): { providerId: string; modelId: string } | null => {
  const at = model?.indexOf("/") ?? -1;
  return model && at > 0 ? { providerId: model.slice(0, at), modelId: model.slice(at + 1) } : null;
};

/** Posts `notes` into `sessionId` as synthetic messages, then the prompt, as React's sendMessage admits its synthetic parts first. */
export async function sendIntoBtw(input: {
  runtimeKey: string;
  sessionId: string;
  directory: string;
  notes: readonly { text: string; metadata?: Metadata }[];
  text: string;
  files: PromptAttachment[];
  picks: BtwPicks;
}): Promise<void> {
  for (const note of input.notes) {
    assertRuntime(input.runtimeKey);
    await opencodeClient.addSessionNote({
      runtimeKey: input.runtimeKey,
      sessionId: input.sessionId,
      directory: input.directory,
      text: note.text,
      metadata: note.metadata ?? {},
    });
  }
  assertRuntime(input.runtimeKey);
  await Data.prompt(input.sessionId, input.text, input.files, input.picks.agent, input.picks.model, input.picks.variant);
}

/**
 * React's startBtwSession (`lib/btw.ts`), step by step on the client NSH has: fork the parent at its
 * head, mark the fork with its parent and boundary, link it from the parent, title it, then send the
 * question with the btw boundary note and a snapshot of the parent's unfinished step. A failure after
 * the fork deletes it and unlinks the parent.
 */
export async function startBtw(input: StartBtwInput): Promise<{ session: Session; boundaryMessageID: string | null }> {
  const panels = useBtwStore.getState();
  if (panels.byParent[input.parentSessionId]?.creating) throw new Error("btw session creation already in progress");
  assertRuntime(input.runtimeKey);
  panels.setPanelState(input.parentSessionId, { creating: true });
  try {
    await waitForConnection();
    assertRuntime(input.runtimeKey);
    const parentTail = await opencodeClient.getSessionMessages(input.parentSessionId, { limit: IN_FLIGHT_TAIL_LIMIT }, input.directory);
    assertRuntime(input.runtimeKey);
    const inFlightNote = buildBtwInFlightNote(parentTail.items);
    const forked = await opencodeClient.forkSession(input.parentSessionId, { directory: input.directory });
    const directory = forked.directory || input.directory;
    let boundaryMessageID: string | null = null;
    try {
      assertRuntime(input.runtimeKey);
      Data.registerSession(forked.id, directory);
      const model = splitModel(input.picks.model);
      const selections = useSelectionStore.getState();
      if (model) selections.saveSessionModelSelection(forked.id, model.providerId, model.modelId);
      if (input.picks.agent) {
        selections.saveSessionAgentSelection(forked.id, input.picks.agent);
        if (model) {
          selections.saveAgentModelForSession(forked.id, input.picks.agent, model.providerId, model.modelId);
          selections.saveAgentModelVariantForSession(forked.id, input.picks.agent, model.providerId, model.modelId, input.picks.variant);
        }
      }
      const permissionMode = permissionModeForNewSession(input.permissionMode, traitsOf(directory).isolated, useUIStore.getState().permissionDefaultMode);
      if (permissionMode !== undefined) {
        // A mode the question was asked in must hold, as React awaits it; the default's may fail with a warning.
        const write = patchSessionMetadata(forked.id, directory, (metadata) => withSessionPermissionMode(metadata, permissionMode), input.runtimeKey);
        if (input.permissionMode !== undefined) await write;
        else await write.catch((error: unknown) => console.warn("Failed to apply the default permission mode to the btw fork:", error));
        assertRuntime(input.runtimeKey);
      }
      const newestCloned = await opencodeClient.getSessionMessages(forked.id, { limit: 1 }, directory);
      boundaryMessageID = newestCloned.items[newestCloned.items.length - 1]?.info.id ?? null;
      await patchSessionMetadata(forked.id, directory, (metadata) =>
        withBtwSessionMarker(metadata, input.parentSessionId, boundaryMessageID), input.runtimeKey);
      void opencodeClient.renameSession(forked.id, btwSessionTitle(input.question), directory).catch(() => undefined);
      await patchSessionMetadata(input.parentSessionId, input.directory, (metadata) =>
        withBtwSessionLink(metadata, forked.id), input.runtimeKey);
      try {
        await sendIntoBtw({
          runtimeKey: input.runtimeKey,
          sessionId: forked.id,
          directory,
          notes: [
            { text: BTW_BOUNDARY_INSTRUCTION },
            ...(inFlightNote ? [{ text: inFlightNote }] : []),
            ...input.context,
          ],
          text: input.question,
          files: input.files,
          picks: input.picks,
        });
      } catch (error) {
        await patchSessionMetadata(input.parentSessionId, input.directory, (metadata) =>
          withoutBtwSessionLink(metadata, forked.id), input.runtimeKey).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      await opencodeClient.deleteSession(forked.id, directory).catch(() => undefined);
      throw error;
    }
    Data.registerSession(forked.id, directory);
    return { session: { ...forked, directory }, boundaryMessageID };
  } finally {
    if (getRuntimeKey() === input.runtimeKey) useBtwStore.getState().setPanelState(input.parentSessionId, { creating: false });
  }
}

/** React's destroyBtwSession: unlink the parent, delete the fork; the panel's state goes either way. */
export async function destroyBtw(ref: BtwRef): Promise<boolean> {
  const panels = useBtwStore.getState();
  panels.setPanelState(ref.parentSessionId, { destroying: true });
  try {
    await patchSessionMetadata(ref.parentSessionId, ref.directory, (metadata) => withoutBtwSessionLink(metadata, ref.btwSessionId))
      .catch(() => undefined);
    return await opencodeClient.deleteSession(ref.btwSessionId, ref.directory);
  } finally {
    useBtwStore.getState().clearPanelState(ref.parentSessionId);
  }
}

/** React's promoteBtwSession: the fork loses its btw marker, the parent its link (the fork's marker comes back when that fails), then the fork opens. */
export async function promoteBtw(ref: BtwRef): Promise<void> {
  const runtimeKey = getRuntimeKey();
  let original: Parameters<typeof withoutBtwSessionMarker>[0] | null = null;
  await patchSessionMetadata(ref.btwSessionId, ref.directory, (metadata) => {
    original = metadata;
    return withoutBtwSessionMarker(metadata);
  }, runtimeKey);
  try {
    await patchSessionMetadata(ref.parentSessionId, ref.directory, (metadata) => withoutBtwSessionLink(metadata, ref.btwSessionId), runtimeKey);
  } catch (error) {
    const restore = original;
    if (restore) await patchSessionMetadata(ref.btwSessionId, ref.directory, () => restore, runtimeKey).catch(() => undefined);
    throw error;
  }
  useBtwStore.getState().clearPanelState(ref.parentSessionId);
  Data.registerSession(ref.btwSessionId, ref.directory);
  void useSessionUIStore.getState().setCurrentSession(ref.btwSessionId, ref.directory);
}

/** The steps the composer calls, through one object so an app test can stand in for the server's side of them. */
export const btwActions = { start: startBtw, destroy: destroyBtw, promote: promoteBtw, sendInto: sendIntoBtw };
