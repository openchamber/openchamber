import { signal } from "nsh";

export function trackReadableServer(initial: string) {
  const server = signal<string | null>(initial || null);
  let opened = false;
  let broken = false;
  return {
    server: () => server(),
    follow(state: string, address: string): boolean {
      if (state === "down") {
        broken = true;
        if (opened) server.set(null);
        return false;
      }
      if (state !== "open") return false;
      const returned = broken;
      opened = true;
      broken = false;
      if (returned) {
        server.set(null);
        queueMicrotask(() => { if (!broken) server.set(address || null); });
      } else server.set(address || null);
      return returned;
    },
  };
}
