import { computed, effect, signal } from "nsh";
import { readFilesystemHomeInfo } from "@/lib/filesystemHomeInfo";
import { chatRootsForHome, type ChatRoots } from "@/lib/chatDirectoryRoots";
import { status } from "./desktop-data";

const snapshot = signal<{ server: string; home: string; roots: ChatRoots } | null>(null);
export const filesystemHome = computed(() => {
  const last = snapshot();
  return last?.server === status().server ? last : null;
});

export function followFilesystemHome(): void {
  const connected = computed(() => status().state === "open" ? status().server : null);
  effect(() => {
    const server = connected();
    if (!server) return;
    let active = true;
    void readFilesystemHomeInfo(fetch).then(info => {
      if (active) snapshot.set({ server, home: info.home, roots: chatRootsForHome(info) });
    }).catch(() => { /* Keep this server's last successful response. */ });
    return () => { active = false; };
  });
}
