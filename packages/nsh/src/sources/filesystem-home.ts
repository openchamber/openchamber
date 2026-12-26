import { computed, effect, signal, untracked } from "nsh";
import { readFilesystemHomeInfo } from "@/lib/filesystemHomeInfo";
import { chatRootsForHome, type ChatRoots } from "@/lib/chatDirectoryRoots";
import { readableServer } from "../state/connection-bridge";
import { getRuntimeKey } from "../state/runtime-switch";
import { status } from "./desktop-data";

const snapshot = signal<{ runtimeKey: string; server: string; home: string; roots: ChatRoots } | null>(null);
export const filesystemHome = computed(() => {
  const last = snapshot();
  return last?.server === status().server && last.runtimeKey === getRuntimeKey() ? last : null;
});

export async function readFilesystemHome(server: string, isCurrent: () => boolean = () => true): Promise<void> {
  const runtimeKey = untracked(getRuntimeKey);
  const info = await readFilesystemHomeInfo(fetch);
  if (isCurrent()) snapshot.set({ runtimeKey, server, home: info.home, roots: chatRootsForHome(info) });
}

export function followFilesystemHome(): void {
  effect(() => {
    const server = readableServer();
    if (!server) return;
    let active = true;
    void readFilesystemHome(server, () => active).catch(() => undefined);
    return () => { active = false; };
  });
}
