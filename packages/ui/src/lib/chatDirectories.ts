import { opencodeClient } from '@/lib/opencode/client';
import { normalizePath } from '@/lib/pathNormalization';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeCleanup } from '@/lib/runtime-cleanup';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { z } from 'zod';

export const CHAT_DRAFT_PROJECT_ID = 'openchamber:chats';
type ChatRoots = { configured: string; legacy: string; canonicalConfigured: string; canonicalLegacy: string };
const chatsRootByRuntime = new Map<string, Promise<ChatRoots>>();
const chatsRootCacheByRuntime = new Map<string, ChatRoots>();
const chatsRootListeners = new Set<() => void>();

const joinPath = (base: string, ...parts: string[]): string =>
  [base.replace(/[\\/]+$/, ''), ...parts].join('/');

function legacyRootForHome(home: string | null | undefined): string | null {
  const normalized = normalizePath(home);
  return normalized ? joinPath(normalized, '.config', 'openchamber', 'chats') : null;
}

const DOT_SEGMENT = /(?:^|\/)\.\.?(?:\/|$)/;

function isWithinRoot(directory: string, root: string): boolean {
  const inside = directory === root
    || (directory.length > root.length && directory.charCodeAt(root.length) === 47 && directory.startsWith(root));
  return inside && !DOT_SEGMENT.test(directory);
}

const storedRootsSchema = z.object({
  configured: z.string().min(1),
  legacy: z.string().min(1),
  canonicalConfigured: z.string().min(1),
  canonicalLegacy: z.string().min(1),
});
const storedRootsByRuntime = new Map<string, ChatRoots | null>();
const storedRootsKey = (runtimeKey: string): string => `oc.chats-roots.v1.${runtimeKey}`;

const readStoredRoots = (runtimeKey: string): ChatRoots | null => {
  if (storedRootsByRuntime.has(runtimeKey)) return storedRootsByRuntime.get(runtimeKey) ?? null;
  let roots: ChatRoots | null = null;
  try {
    roots = storedRootsSchema.safeParse(JSON.parse(getSafeStorage().getItem(storedRootsKey(runtimeKey)) ?? 'null')).data ?? null;
  } catch {
    roots = null;
  }
  storedRootsByRuntime.set(runtimeKey, roots);
  return roots;
};

const storeRoots = (runtimeKey: string, roots: ChatRoots): void => {
  storedRootsByRuntime.set(runtimeKey, roots);
  try {
    getSafeStorage().setItem(storedRootsKey(runtimeKey), JSON.stringify(roots));
  } catch {
    // An unwritable store only costs the next launch its early chats header.
  }
};

function cachedRoots(): ChatRoots | undefined {
  const runtimeKey = getRuntimeKey();
  return chatsRootCacheByRuntime.get(runtimeKey) ?? readStoredRoots(runtimeKey) ?? undefined;
}

const resolveChatsRoot = (normalized: string, roots: ChatRoots): string | null => {
  if (isWithinRoot(normalized, roots.configured) || isWithinRoot(normalized, roots.canonicalConfigured)) return roots.configured;
  return isWithinRoot(normalized, roots.legacy) || isWithinRoot(normalized, roots.canonicalLegacy) ? roots.legacy : null;
};

const machineChatsRoots = (): readonly string[] => {
  const nodes = useNodesStore.getState().nodes;
  if (machineRootsCache?.nodes !== nodes) {
    machineRootsCache = { nodes, roots: [...nodes.values()].flatMap((mark) => mark.chatsRoots) };
  }
  return machineRootsCache.roots;
};
let machineRootsCache: { nodes: ReadonlyMap<string, { chatsRoots: readonly string[] }>; roots: readonly string[] } | null = null;

const resolveMachineChatsRoot = (normalized: string): string | null => {
  const nodeId = nodeIdOfLocation(normalized);
  if (!nodeId) return null;
  for (const root of machineChatsRoots()) {
    if (nodeIdOfLocation(root) === nodeId && isWithinRoot(normalized, root)) return root;
  }
  return null;
};

let chatsRootsVersion = 0;
export function getChatsRootsVersion(): number {
  return chatsRootsVersion;
}
const notifyChatsRootListeners = (): void => {
  chatsRootsVersion += 1;
  for (const listener of chatsRootListeners) listener();
};
let machineRootsSignature = machineChatsRoots().join('\0');
useNodesStore.subscribe(() => {
  const signature = machineChatsRoots().join('\0');
  if (signature === machineRootsSignature) return;
  machineRootsSignature = signature;
  notifyChatsRootListeners();
});

const CHATS_ROOT_CACHE_LIMIT = 5000;
let chatsRootByDirectory: { roots: ChatRoots | undefined; version: number; byDirectory: Map<string, string | null> } | null = null;

export function getChatsRootFromDirectory(directory: string | null | undefined): string | null {
  if (!directory) return null;
  const roots = cachedRoots();
  if (!chatsRootByDirectory || chatsRootByDirectory.roots !== roots || chatsRootByDirectory.version !== chatsRootsVersion) {
    chatsRootByDirectory = { roots, version: chatsRootsVersion, byDirectory: new Map() };
  }
  const { byDirectory } = chatsRootByDirectory;
  const cached = byDirectory.get(directory);
  if (cached !== undefined) return cached;
  const normalized = normalizePath(directory);
  const root = normalized ? (roots ? resolveChatsRoot(normalized, roots) : null) ?? resolveMachineChatsRoot(normalized) : null;
  if (byDirectory.size < CHATS_ROOT_CACHE_LIMIT) byDirectory.set(directory, root);
  return root;
}

export function isChatDirectoryPath(directory: string | null | undefined): boolean {
  return getChatsRootFromDirectory(directory) !== null;
}

export function isChatDirectoryForHome(directory: string | null | undefined, home: string | null | undefined): boolean {
  if (isChatDirectoryPath(directory)) return true;
  const normalized = normalizePath(directory);
  const legacy = legacyRootForHome(home);
  return Boolean(normalized && legacy && isWithinRoot(normalized, legacy));
}

export function getChatsRoot(): string | null {
  return cachedRoots()?.configured ?? null;
}

export function hasConfirmedChatsRoot(): boolean {
  return chatsRootCacheByRuntime.has(getRuntimeKey());
}

export function subscribeChatsRoot(listener: () => void): () => void {
  chatsRootListeners.add(listener);
  return () => chatsRootListeners.delete(listener);
}

async function getChatRoots(): Promise<ChatRoots> {
  const runtimeKey = getRuntimeKey();
  const existing = chatsRootByRuntime.get(runtimeKey);
  if (existing) return existing;
  const pending = opencodeClient.getFilesystemHomeInfo().then(({ home, chatsRoot, canonicalChatsRoot, canonicalLegacyChatsRoot }) => {
    const legacy = legacyRootForHome(home);
    const configured = normalizePath(chatsRoot) ?? legacy;
    if (!legacy || !configured) throw new Error('Unable to resolve chat directories');
    const roots = {
      configured,
      legacy,
      canonicalConfigured: normalizePath(canonicalChatsRoot) ?? configured,
      canonicalLegacy: normalizePath(canonicalLegacyChatsRoot) ?? legacy,
    };
    chatsRootCacheByRuntime.set(runtimeKey, roots);
    storeRoots(runtimeKey, roots);
    notifyChatsRootListeners();
    return roots;
  }).catch((error) => {
    chatsRootByRuntime.delete(runtimeKey);
    throw error;
  });
  chatsRootByRuntime.set(runtimeKey, pending);
  return pending;
}

export async function ensureChatsRootDirectory(): Promise<void> {
  await getChatRoots();
}

export async function resolveChatsRootDirectory(): Promise<string> {
  return (await getChatRoots()).configured;
}

export function warmChatsRootDirectory(): Promise<void> {
  return ensureChatsRootDirectory().catch(() => undefined);
}

export async function createChatDirectory(now = new Date(), current?: () => boolean): Promise<string> {
  const runtimeKey = getRuntimeKey();
  const roots = await getChatRoots();
  if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed while preparing chat directory');
  if (current?.() === false) throw new Error('Chat draft changed');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const id = globalThis.crypto?.randomUUID?.() ?? `${now.getTime()}-${Math.random().toString(36).slice(2)}`;
  const directory = joinPath(roots.configured, date, `session-${id}`);
  await opencodeClient.createDirectory(directory);
  return directory;
}

async function deleteChatDirectoryWithTransport(directory: string, roots: ChatRoots, fetch: typeof globalThis.fetch): Promise<void> {
  const normalized = normalizePath(directory);
  if (!normalized) return;
  const allowedRoots = [roots.configured, roots.legacy, roots.canonicalConfigured, roots.canonicalLegacy];
  if (allowedRoots.includes(normalized)) return;
  if (!allowedRoots.some(root => isWithinRoot(normalized, root))) return;
  const response = await fetch('/api/fs/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: directory }),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Failed to delete chat directory (${response.status})`);
  }
}

export type ChatFolderCleanupGuard = { current: () => boolean; done: () => void };

export async function deleteChatDirectory(directory: string, guard?: ChatFolderCleanupGuard): Promise<void> {
  if (!normalizePath(directory)) return;
  const runtimeKey = getRuntimeKey();
  const visit = guard && captureRuntimeInstance();
  const roots = await getChatRoots();
  if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed while deleting chat directory');
  const isCurrentVisit = guard && visit ? () => visit() && guard.current() : undefined;
  await deleteChatDirectoryWithTransport(directory, roots, (input, init) => runtimeFetch(input, { ...init, isCurrentVisit }));
}

export async function captureChatDirectoryCleanup(runtimeKey: string) {
  const cleanup = await captureRuntimeCleanup(runtimeKey);
  const roots = await getChatRoots();
  if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed while preparing chat cleanup');
  return async (directory: string, guard?: ChatFolderCleanupGuard) => {
    await cleanup(async ({ fetch }) => {
      if (guard?.current() !== false) await deleteChatDirectoryWithTransport(directory, roots, fetch);
      guard?.done();
    });
  };
}
