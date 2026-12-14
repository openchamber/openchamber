import { host } from "nsh";
import { Native } from "openchamber-native";

const enabled = Native.terminalTraceEnabled();
const fixture = enabled && host.params.terminalTraceFixture === "1";

type TerminalTrace = {
  log: (step: string, data: object) => void;
  writes: number;
  inputSeen: boolean;
};

let panel: TerminalTrace | undefined;

export function openTerminalTrace(cwd: string | null): (() => void) | undefined {
  if (!enabled) return;
  const openedAt = Date.now();
  const trace: TerminalTrace = {
    log: (step, data) => console.log(`[trace terminal] ${step} +${Math.max(0, Date.now() - openedAt)}ms ${JSON.stringify(data)}`),
    writes: 0,
    inputSeen: false,
  };
  panel = trace;
  trace.log("panel.open", { cwd });
  return () => {
    if (panel === trace) panel = undefined;
  };
}

export const terminalTrace = () => panel;
export const terminalTraceBytes = (text: string) => new TextEncoder().encode(text).byteLength;

export function terminalTraceUrl(url: string, base = "http://nsh.invalid"): string | null {
  try {
    const parsed = new URL(url, base);
    // Drop credentials, all query values (including nested URLs), and fragments.
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

export function terminalTraceRuntime(runtime: string): string | null {
  if (runtime === "local" || runtime === "mobile-disconnected") return runtime;
  return terminalTraceUrl(runtime.replace(/^url:/, ""));
}

export function traceTerminalWrite(terminal: { text(): Promise<string> }, method: "resetAndWrite" | "write", data: string): void {
  const trace = terminalTrace();
  if (!trace || trace.writes >= 6) return;
  const write = ++trace.writes;
  trace.log("write", { write, method, bytes: terminalTraceBytes(data) });
  void terminal.text().then((text) => {
    const lines = text.split("\n");
    const firstLine = lines[0] ?? "";
    trace.log("emulator.afterWrite", {
      write,
      lineCount: lines.length,
      firstLineLength: firstLine.length,
      // Raw output belongs only to the disposable look stand, before any input.
      firstLine: fixture && !trace.inputSeen ? firstLine.slice(0, 160) : undefined,
    });
  }, () => trace.log("emulator.readError", { write }));
}

const inputCounts = new WeakMap<object, Record<string, number>>();
/** Whether this panel's trace may log one more line of an input step; each step logs at most five. */
export function traceInputAllowed(trace: object, step: string): boolean {
  const counts = inputCounts.get(trace) ?? {};
  counts[step] = (counts[step] ?? 0) + 1;
  inputCounts.set(trace, counts);
  return counts[step] <= 5;
}
