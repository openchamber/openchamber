import type { FilesystemHomeInfo } from './filesystemHomeInfo';
import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { z } from 'zod';

export const CHAT_DRAFT_PROJECT_ID = 'openchamber:chats';
export type ChatRoots = { configured: string; legacy: string; canonicalConfigured: string; canonicalLegacy: string };
const chatsRootCacheByRuntime = new Map<string, ChatRoots>();
const chatsRootListeners = new Set<() => void>();

export const joinChatPath = (base: string, ...parts: string[]): string =>
  [base.replace(/[\\/]+$/, ''), ...parts].join('/');

function legacyRootForHome(home: string | null | undefined): string | null {
  const normalized = normalizePath(home);
  return normalized ? joinChatPath(normalized, '.config', 'openchamber', 'chats') : null;
}

export function chatRootsForHome({ home, chatsRoot, canonicalChatsRoot, canonicalLegacyChatsRoot }: FilesystemHomeInfo): ChatRoots {
  const legacy = legacyRootForHome(home);
  const configured = normalizePath(chatsRoot) ?? legacy;
  if (!legacy || !configured) throw new Error('Unable to resolve chat directories');
  return {
    configured,
    legacy,
    canonicalConfigured: normalizePath(canonicalChatsRoot) ?? configured,
    canonicalLegacy: normalizePath(canonicalLegacyChatsRoot) ?? legacy,
  };
}

const DOT_SEGMENT = /(?:^|\/)\.\.?(?:\/|$)/;

export function isWithinRoot(directory: string, root: string): boolean {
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

const resolveChatsRoot = (directory: string, roots: ChatRoots): string | null => {
  const normalized = normalizePath(directory);
  if (!normalized) return null;
  if (isWithinRoot(normalized, roots.configured) || isWithinRoot(normalized, roots.canonicalConfigured)) return roots.configured;
  return isWithinRoot(normalized, roots.legacy) || isWithinRoot(normalized, roots.canonicalLegacy) ? roots.legacy : null;
};

const CHATS_ROOT_CACHE_LIMIT = 5000;
let chatsRootByDirectory: { roots: ChatRoots; byDirectory: Map<string, string | null> } | null = null;

export function getChatsRootFromDirectory(directory: string | null | undefined): string | null {
  const roots = cachedRoots();
  if (!directory || !roots) return null;
  if (chatsRootByDirectory?.roots !== roots) chatsRootByDirectory = { roots, byDirectory: new Map() };
  const { byDirectory } = chatsRootByDirectory;
  const cached = byDirectory.get(directory);
  if (cached !== undefined) return cached;
  const root = resolveChatsRoot(directory, roots);
  if (byDirectory.size < CHATS_ROOT_CACHE_LIMIT) byDirectory.set(directory, root);
  return root;
}

export function isChatDirectoryPath(directory: string | null | undefined): boolean {
  return getChatsRootFromDirectory(directory) !== null;
}

export function isChatDirectoryForHome(directory: string | null | undefined, home: string | null | undefined, roots?: ChatRoots): boolean {
  if (roots ? directory && resolveChatsRoot(directory, roots) : isChatDirectoryPath(directory)) return true;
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

export function confirmChatRoots(runtimeKey: string, roots: ChatRoots): void {
  chatsRootCacheByRuntime.set(runtimeKey, roots);
  storeRoots(runtimeKey, roots);
  for (const listener of chatsRootListeners) listener();
}
