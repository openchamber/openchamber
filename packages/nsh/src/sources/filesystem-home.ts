import { computed, effect, signal } from "nsh";
import { readFilesystemHomeInfo } from "@/lib/filesystemHomeInfo";
import { chatRootsForHome, type ChatRoots } from "@/lib/chatDirectoryRoots";
import { readableServer } from "../state/connection-bridge";
import { status } from "./desktop-data";

const snapshot = signal<{ server: string; home: string; roots: ChatRoots } | null>(null);
export const filesystemHome = computed(() => {
  const last = snapshot();
  return last?.server === status().server ? last : null;
});

export async function readFilesystemHome(server: string, isCurrent: () => boolean = () => true): Promise<void> {
  const info = await readFilesystemHomeInfo(fetch);
  if (isCurrent()) snapshot.set({ server, home: info.home, roots: chatRootsForHome(info) });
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
