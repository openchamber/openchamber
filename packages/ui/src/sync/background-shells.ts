import { useCallback } from 'react';
import { create } from 'zustand';
import { readBackgroundShellIDFromMetadata, readShellCancellation, readShellCompletion, shellTitleFromCallInput, type RunningShell, type ShellCompletion, type ShellEnd } from '@/lib/opencode/background-shell';
import { opencodeClient } from '@/lib/opencode/client';
import type { SyncEvent } from '@/lib/opencode/events';
import type { Part } from '@/lib/opencode/model';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { normalizePath } from '@/lib/pathNormalization';
import { normalizeProjectPath } from '@/lib/projectResolution';
import { captureRuntimeInstance } from '@/lib/runtime-switch';


export type TrackedShell = RunningShell & {
  directory: string;
  background: boolean;
};

export type EndedShellStatus = 'exited' | 'timeout' | 'killed' | 'stopped' | 'unknown';

export type EndedShell = TrackedShell & {
  status: EndedShellStatus;
  exit?: number;
  endedAt: number;
};

type BackgroundShellsState = {
  byId: ReadonlyMap<string, TrackedShell>;
  sessionIds: ReadonlySet<string>;
  ended: ReadonlyMap<string, EndedShell>;
};

const EMPTY_SESSION_IDS: ReadonlySet<string> = new Set();
export const ENDED_SHELLS_MAX = 200;

export const useBackgroundShellsStore = create<BackgroundShellsState>(() => ({
  byId: new Map(),
  sessionIds: EMPTY_SESSION_IDS,
  ended: new Map(),
}));

const normalizeDirectory = (directory: string): string => normalizeProjectPath(directory) ?? directory;

let revision = 0;
const touchedAt = new Map<string, number>();
const MAX_TOUCHED = 500;
let generation = 0;
const inFlight = new Map<string, Promise<void>>();

type RememberedEnd = { end: ShellEnd | null; endedAt: number; background: boolean; stopped: boolean; recorded: boolean };
const endedBeforeTracking = new Map<string, RememberedEnd>();

const touch = (shellID: string): void => {
  revision += 1;
  touchedAt.delete(shellID);
  touchedAt.set(shellID, revision);
  if (touchedAt.size > MAX_TOUCHED) {
    const oldest = touchedAt.keys().next().value;
    if (oldest !== undefined) touchedAt.delete(oldest);
  }
};

const touchedSince = (shellID: string, since: number): boolean => (touchedAt.get(shellID) ?? 0) > since;

const settledInBackground = new Set<string>();
const titlesByCallID = new Map<string, string>();

const callTitleKey = (sessionID: string, callID: string): string => `${sessionID}\u0000${callID}`;

const rememberCallTitle = (sessionID: string, callID: string | undefined, rawTitle: string | undefined): string | undefined => {
  const title = rawTitle?.trim();
  if (!callID || !title) return undefined;
  const key = callTitleKey(sessionID, callID);
  if (titlesByCallID.get(key) === title) return title;
  titlesByCallID.delete(key);
  titlesByCallID.set(key, title);
  if (titlesByCallID.size > MAX_TOUCHED) {
    const oldest = titlesByCallID.keys().next().value;
    if (oldest !== undefined && oldest !== key) titlesByCallID.delete(oldest);
  }
  return title;
};

const callTitleFor = (sessionID: string, callID: string | undefined): string | undefined => (
  callID ? titlesByCallID.get(callTitleKey(sessionID, callID)) : undefined
);

const withShellCallTitle = (
  base: ReadonlyMap<string, TrackedShell>,
  sessionID: string,
  callID: string | undefined,
  rawTitle: string | undefined,
): Map<string, TrackedShell> | null => {
  const title = rememberCallTitle(sessionID, callID, rawTitle);
  if (!title || !callID) return null;
  let draft: Map<string, TrackedShell> | null = null;
  for (const [shellID, shell] of base) {
    if (shell.sessionID !== sessionID || shell.callID !== callID || shell.title === title) continue;
    draft ??= new Map(base);
    draft.set(shellID, { ...shell, title });
  }
  return draft;
};

const rememberSettledInBackground = (shellID: string): void => {
  settledInBackground.add(shellID);
  if (settledInBackground.size > MAX_TOUCHED) {
    const oldest = settledInBackground.values().next().value;
    if (oldest !== undefined) settledInBackground.delete(oldest);
  }
};

const backgroundedShellID = (payload: SyncEvent): string | undefined => {
  if (payload.type !== 'message.tool.transition') return undefined;
  const { transition } = payload.properties;
  if (transition.kind !== 'success' || transition.metadata?.shellID === undefined) return undefined;
  return readBackgroundShellIDFromMetadata(transition.metadata);
};

const sessionIdsOf = (byId: ReadonlyMap<string, TrackedShell>, previous: ReadonlySet<string>): ReadonlySet<string> => {
  const next = new Set<string>();
  for (const shell of byId.values()) next.add(shell.sessionID);
  const same = next.size === previous.size && [...next].every((id) => previous.has(id));
  return same ? previous : next;
};

const publish = (byId: Map<string, TrackedShell> | null, ended: ReadonlyMap<string, EndedShell> | null): void => {
  const state = useBackgroundShellsStore.getState();
  useBackgroundShellsStore.setState({
    byId: byId ?? state.byId,
    sessionIds: byId ? sessionIdsOf(byId, state.sessionIds) : state.sessionIds,
    ended: ended ?? state.ended,
  });
};

const stopNoted = new Set<string>();

const rememberStopNoted = (shellID: string): void => {
  stopNoted.add(shellID);
  if (stopNoted.size > MAX_TOUCHED) {
    const oldest = stopNoted.values().next().value;
    if (oldest !== undefined) stopNoted.delete(oldest);
  }
};

const endedFrom = (shell: TrackedShell, end: ShellEnd | null, endedAt: number, stopped = stopNoted.has(shell.id)): EndedShell => {
  if (end === null) return { ...shell, status: 'unknown', endedAt };
  if (end.kind === 'removed' || (end.exit === undefined && stopped)) return { ...shell, status: 'stopped', endedAt };
  return end.exit === undefined
    ? { ...shell, status: end.status, endedAt }
    : { ...shell, status: end.status, exit: end.exit, endedAt };
};

const rememberEnd = (shellID: string, end: ShellEnd | null, endedAt: number): RememberedEnd => {
  const previous = endedBeforeTracking.get(shellID);
  if (previous) {
    if (previous.end === null && end !== null) {
      previous.end = end;
      previous.endedAt = endedAt;
      previous.stopped ||= stopNoted.has(shellID);
      previous.recorded = false;
    }
    return previous;
  }
  const value = { end, endedAt, background: settledInBackground.has(shellID), stopped: stopNoted.has(shellID), recorded: false };
  endedBeforeTracking.set(shellID, value);
  if (endedBeforeTracking.size > MAX_TOUCHED) {
    const oldest = endedBeforeTracking.keys().next().value;
    if (oldest !== undefined) endedBeforeTracking.delete(oldest);
  }
  return value;
};

const endOfCompletion = (completion: ShellCompletion): ShellEnd => {
  if (completion.state === 'cancelled') return { kind: 'removed' };
  const end: ShellEnd = {
    kind: 'exited',
    status: completion.timeout ? 'timeout' : completion.signal !== undefined ? 'killed' : 'exited',
  };
  if (end.kind === 'exited' && completion.exit !== undefined) end.exit = completion.exit;
  return end;
};

const recordLateEnd = (shell: TrackedShell, remembered: RememberedEnd, ended: EndedShell[]): void => {
  if (remembered.recorded) return;
  ended.push(endedFrom(shell, remembered.end, remembered.endedAt, remembered.stopped));
  remembered.recorded = true;
};

const withEnded = (ended: ReadonlyMap<string, EndedShell>, added: readonly EndedShell[]): ReadonlyMap<string, EndedShell> => {
  const next = new Map(ended);
  for (const shell of added) {
    next.delete(shell.id);
    next.set(shell.id, shell);
  }
  for (const id of next.keys()) {
    if (next.size <= ENDED_SHELLS_MAX) break;
    next.delete(id);
  }
  return next;
};

const sameShell = (left: TrackedShell | undefined, right: TrackedShell): boolean => (
  left !== undefined
  && left.directory === right.directory
  && left.sessionID === right.sessionID
  && left.command === right.command
  && left.file === right.file
  && left.startedAt === right.startedAt
  && left.background === right.background
  && left.callID === right.callID
  && left.title === right.title
);

type SettleOutcome = 'background' | 'ended';
type SettleWaiter = { resolve: (outcome: SettleOutcome) => void; reject: (error: Error) => void };
type ShellSettleWait = { settled: Promise<SettleOutcome>; cancel: () => void };
const settleWaiters = new Map<string, SettleWaiter>();

const endShell = (
  current: ReadonlyMap<string, TrackedShell>,
  shellID: string,
  end: ShellEnd | null,
  endedAt: number,
  ended: EndedShell[],
  settled: Array<[string, SettleOutcome]>,
): Map<string, TrackedShell> | null => {
  touch(shellID);
  const remembered = rememberEnd(shellID, end, endedAt);
  const tracked = current.get(shellID);
  if (tracked?.background) remembered.background = true;
  settledInBackground.delete(shellID);
  stopNoted.delete(shellID);
  if (settleWaiters.has(shellID)) settled.push([shellID, 'ended']);
  if (!tracked) {
    const previous = useBackgroundShellsStore.getState().ended.get(shellID);
    if (previous) recordLateEnd(previous, remembered, ended);
    return null;
  }
  const draft = new Map(current);
  draft.delete(shellID);
  recordLateEnd(tracked, remembered, ended);
  return draft;
};

export const waitForShellSettle = (shellID: string, timeoutMs: number): ShellSettleWait => {
  if (endedBeforeTracking.has(shellID)) return { settled: Promise.resolve('ended'), cancel: () => {} };
  settleWaiters.get(shellID)?.reject(new Error('Replaced by a newer wait for the same command.'));
  let cancel = (): void => {};
  const settled = new Promise<SettleOutcome>((resolve, reject) => {
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      if (settleWaiters.get(shellID) === waiter) settleWaiters.delete(shellID);
      settle();
    };
    const waiter: SettleWaiter = {
      resolve: (outcome) => finish(() => resolve(outcome)),
      reject: (error) => finish(() => reject(error)),
    };
    const timer = setTimeout(() => waiter.reject(new Error('The command did not move to the background in time.')), timeoutMs);
    settleWaiters.set(shellID, waiter);
    cancel = () => waiter.reject(new Error('Cancelled.'));
  });
  return { settled, cancel };
};

export const hasEndedBackgroundShell = (shellID: string): boolean => endedBeforeTracking.has(shellID);

export const applyBackgroundShellEvents = (rawDirectory: string, payloads: readonly SyncEvent[]): void => {
  let draft: Map<string, TrackedShell> | null = null;
  const ended: EndedShell[] = [];
  const settled: Array<[string, SettleOutcome]> = [];
  const current = (): ReadonlyMap<string, TrackedShell> => draft ?? useBackgroundShellsStore.getState().byId;
  for (const payload of payloads) {
    if (payload.type === 'shell.started') {
      const listed = payload.properties.shell;
      const { id } = listed;
      const existing = current().get(id);
      const remembered = endedBeforeTracking.get(id);
      if (!existing && !remembered) opencodeClient.invalidateShellStopList(normalizeDirectory(rawDirectory));
      const background = existing?.background ?? remembered?.background ?? settledInBackground.has(id);
      const listedTitle = listed.title?.trim() || undefined;
      const title = listedTitle ?? callTitleFor(listed.sessionID, listed.callID) ?? existing?.title;
      if (title) rememberCallTitle(listed.sessionID, listed.callID, title);
      const shell: TrackedShell = {
        ...listed,
        directory: normalizeDirectory(rawDirectory),
        background,
      };
      if (title) shell.title = title;
      touch(shell.id);
      if (remembered) {
        recordLateEnd(shell, remembered, ended);
        continue;
      }
      if (sameShell(existing, shell)) continue;
      draft ??= new Map(current());
      draft.set(shell.id, shell);
      continue;
    }
    if (payload.type === 'shell.ended') {
      const { shellID, end, endedAt } = payload.properties;
      const next = endShell(current(), shellID, end, endedAt, ended, settled);
      if (next) draft = next;
      continue;
    }
    if (payload.type === 'message.part.updated') {
      const part = payload.properties.part;
      if (part.type === 'tool') {
        const titled = withShellCallTitle(
          current(),
          part.sessionID,
          part.callID,
          shellTitleFromCallInput(part.state.input),
        );
        if (titled) draft = titled;
      }
      continue;
    }
    if (payload.type === 'message.tool.transition') {
      const { sessionID, partID, transition } = payload.properties;
      if (transition.kind === 'called') {
        const titled = withShellCallTitle(current(), sessionID, partID, shellTitleFromCallInput(transition.input));
        if (titled) draft = titled;
      }
    }
    if (payload.type === 'message.updated') {
      const { info } = payload.properties;
      const stopped = readShellCancellation(info);
      if (stopped) stopped.shellIDs.forEach(rememberStopNoted);
      const completion = readShellCompletion(info);
      if (completion) {
        const next = endShell(current(), completion.shellID, endOfCompletion(completion), completion.endedAt, ended, settled);
        if (next) draft = next;
      }
      continue;
    }
    const backgroundedID = backgroundedShellID(payload);
    if (backgroundedID === undefined || endedBeforeTracking.has(backgroundedID)) continue;
    if (settleWaiters.has(backgroundedID)) settled.push([backgroundedID, 'background']);
    const tracked = current().get(backgroundedID);
    if (!tracked) {
      rememberSettledInBackground(backgroundedID);
      continue;
    }
    if (tracked.background) continue;
    draft ??= new Map(current());
    draft.set(backgroundedID, { ...tracked, background: true });
  }
  if (draft || ended.length > 0) publish(draft, ended.length > 0 ? withEnded(useBackgroundShellsStore.getState().ended, ended) : null);
  for (const [shellID, outcome] of settled) settleWaiters.get(shellID)?.resolve(outcome);
};

export const retireMissingBackgroundShells = (shellIDs: readonly string[]): void => {
  let draft: Map<string, TrackedShell> | null = null;
  const ended: EndedShell[] = [];
  const settled: Array<[string, SettleOutcome]> = [];
  const current = (): ReadonlyMap<string, TrackedShell> => draft ?? useBackgroundShellsStore.getState().byId;
  for (const shellID of shellIDs) {
    const next = endShell(current(), shellID, null, Date.now(), ended, settled);
    if (next) draft = next;
  }
  if (draft || ended.length > 0) publish(draft, ended.length > 0 ? withEnded(useBackgroundShellsStore.getState().ended, ended) : null);
  for (const [shellID, outcome] of settled) settleWaiters.get(shellID)?.resolve(outcome);
};

export const replaceDirectoryShells = (rawDirectory: string, shells: readonly RunningShell[], since: number): void => {
  const directory = normalizeDirectory(rawDirectory);
  const state = useBackgroundShellsStore.getState();
  let draft: Map<string, TrackedShell> | null = null;
  const ended: EndedShell[] = [];
  const listed = new Set(shells.map((shell) => shell.id));
  for (const [id, shell] of state.byId) {
    if (shell.directory !== directory || listed.has(id) || touchedSince(id, since)) continue;
    draft ??= new Map(state.byId);
    draft.delete(id);
    ended.push(endedFrom(shell, null, Date.now()));
  }
  for (const listedShell of shells) {
    if (touchedSince(listedShell.id, since)) continue;
    const existing = state.byId.get(listedShell.id);
    const remembered = endedBeforeTracking.get(listedShell.id);
    if (!existing && !remembered) opencodeClient.invalidateShellStopList(directory);
    const listedTitle = listedShell.title?.trim() || undefined;
    const title = listedTitle ?? callTitleFor(listedShell.sessionID, listedShell.callID) ?? existing?.title;
    if (title) rememberCallTitle(listedShell.sessionID, listedShell.callID, title);
    const shell: TrackedShell = {
      ...listedShell,
      directory,
      background: existing?.background ?? remembered?.background ?? true,
    };
    if (title) shell.title = title;
    if (remembered) {
      recordLateEnd(shell, remembered, ended);
      continue;
    }
    if (sameShell(existing, shell)) continue;
    draft ??= new Map(state.byId);
    draft.set(shell.id, shell);
  }
  if (draft || ended.length > 0) publish(draft, ended.length > 0 ? withEnded(state.ended, ended) : null);
  for (const shell of ended) settleWaiters.get(shell.id)?.resolve('ended');
};

export const backgroundShellRevision = (): number => revision;

export const refreshBackgroundShells = (
  directory: string,
  listRunningShells: (directory: string) => Promise<{ directory: string; shells: RunningShell[] }>,
): Promise<void> => {
  const key = normalizeDirectory(directory);
  const existing = inFlight.get(key);
  if (existing) return existing;
  const startedGeneration = generation;
  const since = revision;
  const pending = (async () => {
    const listed = await listRunningShells(directory);
    if (startedGeneration !== generation) return;
    replaceDirectoryShells(listed.directory, listed.shells, since);
  })();
  inFlight.set(key, pending);
  const clear = () => { if (inFlight.get(key) === pending) inFlight.delete(key); };
  void pending.then(clear, clear);
  return pending;
};

export const directoriesWithRunningShells = (): string[] => {
  const directories = new Set<string>();
  for (const shell of useBackgroundShellsStore.getState().byId.values()) directories.add(shell.directory);
  return [...directories];
};

export const refreshTrackedBackgroundShells = async (excluded: ReadonlySet<string> = new Set()): Promise<void> => {
  const reads = directoriesWithRunningShells()
    .filter((directory) => !excluded.has(directory) && !excluded.has(normalizePath(directory) ?? directory))
    .map((directory) => runBackgroundNetworkTask(() => refreshBackgroundShells(directory, (target) => opencodeClient.listRunningShells(target))));
  const results = await Promise.allSettled(reads);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
};

export const stopTrackedBackgroundShells = async (
  params: Parameters<typeof opencodeClient.stopBackgroundShells>[0],
): Promise<readonly string[]> => {
  const ownsRuntime = captureRuntimeInstance();
  try {
    const missing = (await opencodeClient.stopBackgroundShells(params)) ?? [];
    if (ownsRuntime()) retireMissingBackgroundShells(missing);
    return ownsRuntime() ? missing : [];
  } catch (error) {
    if (ownsRuntime() && params.shells.length > 1) {
      for (const directory of new Set(params.shells.map((shell) => shell.shellDirectory))) {
        void refreshBackgroundShells(directory, (target) => opencodeClient.listRunningShells(target)).catch(() => undefined);
      }
    }
    throw error;
  }
};

export const adoptBackgroundShellTitlesFromParts = (partsByMessage: Iterable<readonly Part[]>): void => {
  const state = useBackgroundShellsStore.getState();
  let draft: Map<string, TrackedShell> | null = null;
  for (const parts of partsByMessage) {
    for (const part of parts) {
      if (part.type !== 'tool') continue;
      const titled = withShellCallTitle(
        draft ?? state.byId,
        part.sessionID,
        part.callID,
        shellTitleFromCallInput(part.state.input),
      );
      if (titled) draft = titled;
    }
  }
  if (draft) publish(draft, null);
};

export const resetBackgroundShells = (): void => {
  generation += 1;
  revision = 0;
  touchedAt.clear();
  endedBeforeTracking.clear();
  inFlight.clear();
  settledInBackground.clear();
  titlesByCallID.clear();
  stopNoted.clear();
  for (const waiter of [...settleWaiters.values()]) waiter.reject(new Error('The runtime changed.'));
  useBackgroundShellsStore.setState({ byId: new Map(), sessionIds: EMPTY_SESSION_IDS, ended: new Map() });
};

export const sessionsInTree = (
  sessionIds: Iterable<string>,
  rootId: string,
  parentOf: (sessionId: string) => string | undefined,
): string[] => {
  const inTree: string[] = [];
  for (const sessionId of sessionIds) {
    const seen = new Set<string>();
    let current: string | undefined = sessionId;
    while (current !== undefined && !seen.has(current)) {
      if (current === rootId) {
        inTree.push(sessionId);
        break;
      }
      seen.add(current);
      current = parentOf(current);
    }
  }
  return inTree.sort();
};

export const backgroundShellsOfSessions = (
  byId: ReadonlyMap<string, TrackedShell>,
  sessionIds: ReadonlySet<string>,
): TrackedShell[] => {
  const shells: TrackedShell[] = [];
  for (const shell of byId.values()) {
    if (shell.background && sessionIds.has(shell.sessionID)) shells.push(shell);
  }
  return shells.sort((left, right) => left.startedAt - right.startedAt || left.id.localeCompare(right.id));
};

export const useRunningShell = (shellID: string | undefined): TrackedShell | undefined => (
  useBackgroundShellsStore(useCallback((state) => (shellID ? state.byId.get(shellID) : undefined), [shellID]))
);
