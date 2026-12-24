import { Storage as NativeStorage } from "nsh";

export type SyncStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  key(index: number): string | null;
  readonly length: number;
};

export type MirrorState = { durable: true } | { durable: false; reason: unknown };

function memoryStorage(entries: Map<string, string>, write?: { set(key: string, value: string): void; remove(key: string): void; clear(): void }): SyncStorage {
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      const text = String(value);
      if (entries.get(key) === text) return;
      entries.set(key, text);
      write?.set(key, text);
    },
    removeItem: (key) => {
      entries.delete(key);
      write?.remove(key);
    },
    clear: () => {
      entries.clear();
      write?.clear();
    },
    key: (index) => [...entries.keys()][index] ?? null,
    get length() {
      return entries.size;
    },
  };
}

// Mirror writes synchronously. Replay native operations in order, removing each only on acknowledgement.
const entries = new Map<string, string>();

type NativeOp =
  | { kind: "set"; key: string; value: string }
  | { kind: "remove"; key: string }
  | { kind: "clear" };

const queue: NativeOp[] = [];
const pendingKeys = new Set<string>();
const keyVersions = new Map<string, number>();
let mutationSeq = 0;
let clearVersion = 0;

let drainTask: Promise<void> | undefined;

let state: MirrorState = { durable: true };
const stateListeners = new Set<(state: MirrorState) => void>();

const notifyState = (): void => {
  for (const listener of [...stateListeners]) listener(state);
};

const degrade = (reason: unknown): void => {
  const announce = state.durable;
  state = { durable: false, reason };
  if (announce) notifyState();
};

const writeNative = (op: NativeOp): Promise<void> => {
  if (op.kind === "set") return NativeStorage.setItem(op.key, op.value);
  if (op.kind === "remove") return NativeStorage.removeItem(op.key);
  return NativeStorage.clear();
};

const drain = (retry = false): Promise<void> => {
  if (drainTask) return drainTask;
  drainTask = Promise.resolve().then(async () => {
    try {
      while (queue.length > 0 && (state.durable || retry)) {
        const op = queue[0];
        try {
          await writeNative(op);
        } catch (reason) {
          degrade(reason);
          return;
        }
        queue.shift();
        if (op.kind !== "clear" && !queue.some((next) => next.kind !== "clear" && next.key === op.key)) {
          pendingKeys.delete(op.key);
        }
        if (queue.length === 0 && state.durable) notifyState();
      }
    } finally {
      drainTask = undefined;
    }
  });
  return drainTask;
};

const runHydration = async (): Promise<void> => {
  const generation = clearVersion;
  const keys = await NativeStorage.keys();
  if (generation !== clearVersion || queue.some((op) => op.kind === "clear")) return;
  const snapshot = new Map<string, number>();
  for (const key of keys) snapshot.set(key, keyVersions.get(key) ?? -1);
  for (const key of keys) {
    if (pendingKeys.has(key)) continue;
    if (snapshot.get(key) !== (keyVersions.get(key) ?? -1)) continue;
    const value = await NativeStorage.getItem(key);
    if (generation !== clearVersion) return;
    if (snapshot.get(key) !== (keyVersions.get(key) ?? -1)) continue;
    if (value === null) entries.delete(key);
    else if (entries.get(key) !== value) entries.set(key, value);
  }
};

let hydration: Promise<void> | undefined;
const hydrate = (): Promise<void> => {
  if (!hydration) hydration = runHydration().finally(() => (hydration = undefined));
  return hydration;
};

const loadMirror = async (): Promise<void> => {
  try {
    await hydrate();
  } catch (reason) {
    degrade(reason);
  }
};

const recover = async (): Promise<MirrorState> => {
  try {
    await hydrate();
  } catch (reason) {
    degrade(reason);
    return state;
  }
  await drain(true);
  if (!state.durable && queue.length === 0) {
    state = { durable: true };
    notifyState();
  }
  return state;
};

let recovering: Promise<MirrorState> | undefined;

const enqueue = (op: NativeOp): void => {
  const before = queue.length;
  if (op.kind === "clear") clearVersion++;
  else {
    keyVersions.set(op.key, ++mutationSeq);
    pendingKeys.add(op.key);
  }
  queue.push(op);
  if (state.durable && before === 0) notifyState();
  if (!state.durable && !recovering) void recoverStorage();
  if (state.durable) void drain();
};

export const localStorage: SyncStorage = memoryStorage(entries, {
  set: (key, value) => enqueue({ kind: "set", key, value }),
  remove: (key) => enqueue({ kind: "remove", key }),
  clear: () => enqueue({ kind: "clear" }),
});

export const localStorageState = (): MirrorState => state;

export const pendingStorageWrites = (): number => queue.length;

export const subscribeStorageState = (listener: (state: MirrorState) => void): (() => void) => {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
};

export const recoverStorage = (): Promise<MirrorState> => {
  if (!recovering) recovering = recover().finally(() => (recovering = undefined));
  return recovering;
};

export const storageReady: Promise<void> = loadMirror();

export function writeStorageNow(): void {
  for (const op of queue) void writeNative(op).catch(() => undefined);
}

export async function settleStorageWrites(): Promise<void> {
  while (recovering || drainTask) {
    if (recovering) await recovering;
    if (drainTask) await drainTask;
  }
  if (state.durable && queue.length > 0) await drain();
}

export const sessionStorage: SyncStorage = memoryStorage(new Map());
