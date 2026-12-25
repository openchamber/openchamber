import { effect, signal, type Accessor } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";

const MAX_OUTPUT_CHARS = 256 * 1024;
const POLL_INTERVAL_MS = 1000;
const MAX_POLL_INTERVAL_MS = 4000;

export const keepTail = (text: string): string => {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  const cut = text.slice(text.length - MAX_OUTPUT_CHARS);
  const lineStart = cut.indexOf("\n");
  return lineStart === -1 ? cut : cut.slice(lineStart + 1);
};

export function followShellOutput(shell: { id: Accessor<string | null>; directory: Accessor<string | undefined> }): Accessor<string> {
  const output = signal("");
  effect(() => {
    const shellID = shell.id();
    const directory = shell.directory();
    if (!shellID || !directory) return;
    let cancelled = false;
    let cursor: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = POLL_INTERVAL_MS;
    output.set("");
    const read = async () => {
      try {
        const page = await opencodeClient.readShellOutput(shellID, directory, cursor);
        if (cancelled) return;
        const first = cursor === undefined;
        cursor = page.cursor;
        let text = page.output;
        if (first && page.skipped) {
          const lineStart = text.indexOf("\n");
          text = lineStart === -1 ? "" : text.slice(lineStart + 1);
        }
        if (first) output.set(keepTail(text));
        else if (text) output.update((previous) => keepTail(previous + text));
        delay = first || text ? POLL_INTERVAL_MS : Math.min(delay * 2, MAX_POLL_INTERVAL_MS);
      } catch {
        delay = Math.min(delay * 2, MAX_POLL_INTERVAL_MS);
      }
      if (!cancelled) timer = setTimeout(() => { void read(); }, delay);
    };
    void read();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  });
  return output;
}
