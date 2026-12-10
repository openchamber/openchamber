import { opencodeClient } from '@/lib/opencode/client';
import { normalizePath } from '@/lib/pathNormalization';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeCleanup } from '@/lib/runtime-cleanup';
import { getRuntimeKey } from '@/lib/runtime-switch';

import { chatRootsForHome, confirmChatRoots, isWithinRoot, joinChatPath as joinPath, type ChatRoots } from './chatDirectoryRoots';

export { CHAT_DRAFT_PROJECT_ID, getChatsRootFromDirectory, isChatDirectoryPath, isChatDirectoryForHome, getChatsRoot, hasConfirmedChatsRoot, subscribeChatsRoot } from './chatDirectoryRoots';

const chatsRootByRuntime = new Map<string, Promise<ChatRoots>>();

async function getChatRoots(): Promise<ChatRoots> {
  const runtimeKey = getRuntimeKey();
  const existing = chatsRootByRuntime.get(runtimeKey);
  if (existing) return existing;
  const pending = opencodeClient.getFilesystemHomeInfo().then(({ home, chatsRoot, canonicalChatsRoot, canonicalLegacyChatsRoot }) => {
    const roots = chatRootsForHome({ home, chatsRoot, canonicalChatsRoot, canonicalLegacyChatsRoot });
    confirmChatRoots(runtimeKey, roots);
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

export async function createChatDirectory(now = new Date()): Promise<string> {
  const runtimeKey = getRuntimeKey();
  const roots = await getChatRoots();
  if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed while preparing chat directory');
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

export async function deleteChatDirectory(directory: string): Promise<void> {
  if (!normalizePath(directory)) return;
  const runtimeKey = getRuntimeKey();
  const roots = await getChatRoots();
  if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed while deleting chat directory');
  await deleteChatDirectoryWithTransport(directory, roots, runtimeFetch);
}

export async function captureChatDirectoryCleanup(runtimeKey: string): Promise<(directory: string) => Promise<void>> {
  const cleanup = await captureRuntimeCleanup(runtimeKey);
  const roots = await getChatRoots();
  if (getRuntimeKey() !== runtimeKey) throw new Error('Runtime changed while preparing chat cleanup');
  return async (directory) => {
    await cleanup(async ({ fetch }) => {
      await deleteChatDirectoryWithTransport(directory, roots, fetch);
    });
  };
}
