import { platform, type Accessor } from "nsh";

import type { TerminalAPI, TerminalStreamEvent } from "@/lib/api/types";
import { terminalSessionListSchema, terminalSessionsOn } from "@/lib/terminalSessionList";

export type TerminalServerSessions = {
  revision: Accessor<{ revision: number }>;
  list: () => Promise<string>;
};

const authorityAPIs = new WeakMap<TerminalServerSessions, WeakMap<TerminalAPI, TerminalAPI>>();

export function terminalAuthorityAPI(source: TerminalServerSessions, terminal: TerminalAPI): TerminalAPI {
  let byTerminal = authorityAPIs.get(source);
  if (!byTerminal) {
    byTerminal = new WeakMap();
    authorityAPIs.set(source, byTerminal);
  }
  let api = byTerminal.get(terminal);
  if (!api) {
    api = {
      ...terminal,
      listSessions: async (listing) => {
        if (listing) {
          if (!terminal.listSessions) throw new Error("Terminal authority is unavailable for this server");
          return terminal.listSessions(listing);
        }
        return terminalSessionsOn(terminalSessionListSchema.parse(JSON.parse(await source.list())), "");
      },
    };
    byTerminal.set(terminal, api);
  }
  return api;
}
export const FALLBACK_TERMINAL_SIZE = { cols: 80, rows: 24 } as const;
export const RECONNECT_ATTEMPTS_BEFORE_ERROR = 5;

export type Size = { cols: number; rows: number };

export const snapshotSize = (event: Pick<TerminalStreamEvent, "cols" | "rows">): Size | undefined =>
  event.cols !== undefined && event.rows !== undefined ? { cols: event.cols, rows: event.rows } : undefined;
export const nativeTouch = platform.os === "ios" || platform.os === "android";

export const messageOr = (error: Error | null, fallback: string) => error?.message ?? fallback;
