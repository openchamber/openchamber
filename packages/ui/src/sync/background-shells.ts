import { useCallback } from 'react';
import { create } from 'zustand';
import {
  readBackgroundShellIDFromMetadata,
  readShellCancellation,
  readShellCompletion,
  shellTitleFromCallInput,
  type RunningShell,
  type ShellCompletion,
  type ShellEnd,
} from '@/lib/opencode/background-shell';
import type { SyncEvent } from '@/lib/opencode/events';
import type { Part } from '@/lib/opencode/model';
import { normalizeProjectPath } from '@/lib/projectResolution';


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
const endedBeforeStart = new Set<string>();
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

const rememberEndedBeforeStart = (shellID: string): void => {
  endedBeforeStart.delete(shellID);
  endedBeforeStart.add(shellID);
  if (endedBeforeStart.size > MAX_TOUCHED) {
    const oldest = endedBeforeStart.values().next().value;
    if (oldest !== undefined) endedBeforeStart.delete(oldest);
  }
};

const shellEndFromCompletion = (completion: ShellCompletion): ShellEnd => {
  if (completion.state === 'cancelled') return { kind: 'removed' };
  if (completion.timeout) return { kind: 'exited', status: 'timeout', exit: completion.exit };
  if (completion.signal !== undefined) return { kind: 'exited', status: 'killed', exit: completion.exit };
  return { kind: 'exited', status: 'exited', exit: completion.exit };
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

const publish = (byId: Map<string, TrackedShell>, ended: ReadonlyMap<string, EndedShell> | null): void => {
  const state = useBackgroundShellsStore.getState();
  useBackgroundShellsStore.setState({ byId, sessionIds: sessionIdsOf(byId, state.sessionIds), ended: ended ?? state.ended });
};

const stopNoted = new Set<string>();

const rememberStopNoted = (shellID: string): void => {
  stopNoted.add(shellID);
  if (stopNoted.size > MAX_TOUCHED) {
    const oldest = stopNoted.values().next().value;
    if (oldest !== undefined) stopNoted.delete(oldest);
  }
};

const endedFrom = (shell: TrackedShell, end: ShellEnd | null, endedAt: number): EndedShell => {
  if (end === null) return { ...shell, status: 'unknown', endedAt };
  if (end.kind === 'removed' || (end.exit === undefined && stopNoted.has(shell.id))) return { ...shell, status: 'stopped', endedAt };
  return end.exit === undefined
    ? { ...shell, status: end.status, endedAt }
    : { ...shell, status: end.status, exit: end.exit, endedAt };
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


export const waitForShellSettle = (shellID: string, timeoutMs: number): ShellSettleWait => {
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

export const applyBackgroundShellEvents = (rawDirectory: string, payloads: readonly SyncEvent[]): void => {
  let draft: Map<string, TrackedShell> | null = null;
  const ended: EndedShell[] = [];
  const settled: Array<[string, SettleOutcome]> = [];
  const current = (): ReadonlyMap<string, TrackedShell> => draft ?? useBackgroundShellsStore.getState().byId;
  const finishShell = (shellID: string, end: ShellEnd, endedAt: number): void => {
    touch(shellID);
    settledInBackground.delete(shellID);
    if (settleWaiters.has(shellID)) settled.push([shellID, 'ended']);
    const tracked = current().get(shellID);
    if (!tracked) {
      rememberEndedBeforeStart(shellID);
      return;
    }
    draft ??= new Map(current());
    draft.delete(shellID);
    ended.push(endedFrom(tracked, end, endedAt));
    stopNoted.delete(shellID);
  };
  for (const payload of payloads) {
    if (payload.type === 'shell.started') {
      const listed = payload.properties.shell;
      const { id } = listed;
      if (endedBeforeStart.delete(id)) {
        touch(id);
        continue;
      }
      const existing = current().get(id);
      const background = existing?.background ?? settledInBackground.has(id);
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
      if (sameShell(existing, shell)) continue;
      draft ??= new Map(current());
      draft.set(shell.id, shell);
      continue;
    }
    if (payload.type === 'shell.ended') {
      const { shellID, end, endedAt } = payload.properties;
      finishShell(shellID, end, endedAt);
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
      const stopped = readShellCancellation(payload.properties.info);
      if (stopped) stopped.shellIDs.forEach(rememberStopNoted);
      const completion = readShellCompletion(payload.properties.info);
      if (completion) finishShell(completion.shellID, shellEndFromCompletion(completion), completion.endedAt);
      continue;
    }
    const backgroundedID = backgroundedShellID(payload);
    if (backgroundedID === undefined) continue;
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
  if (draft) publish(draft, ended.length > 0 ? withEnded(useBackgroundShellsStore.getState().ended, ended) : null);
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
    const listedTitle = listedShell.title?.trim() || undefined;
    const title = listedTitle ?? callTitleFor(listedShell.sessionID, listedShell.callID) ?? existing?.title;
    if (title) rememberCallTitle(listedShell.sessionID, listedShell.callID, title);
    const shell: TrackedShell = {
      ...listedShell,
      directory,
      background: existing?.background ?? true,
    };
    if (title) shell.title = title;
    if (sameShell(existing, shell)) continue;
    draft ??= new Map(state.byId);
    draft.set(shell.id, shell);
  }
  if (draft) publish(draft, ended.length > 0 ? withEnded(state.ended, ended) : null);
  for (const shell of ended) settleWaiters.get(shell.id)?.resolve('ended');
};

export const backgroundShellRevision = (): number => revision;

export const refreshBackgroundShells = async (
  directory: string,
  listRunningShells: (directory: string) => Promise<{ directory: string; shells: RunningShell[] }>,
): Promise<void> => {
  const startedGeneration = generation;
  const since = revision;
  const listed = await listRunningShells(directory);
  if (startedGeneration !== generation) return;
  replaceDirectoryShells(listed.directory, listed.shells, since);
};

export const directoriesWithRunningShells = (): string[] => {
  const directories = new Set<string>();
  for (const shell of useBackgroundShellsStore.getState().byId.values()) directories.add(shell.directory);
  return [...directories];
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
  settledInBackground.clear();
  endedBeforeStart.clear();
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
