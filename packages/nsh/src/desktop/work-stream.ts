import { streamedRoute } from "../host/route-stream";
import type { WatchWork } from "./keep-awake";

const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 30_000;
const SILENCE_MS = 15_000;
const HEARTBEAT = 3;

async function readWork(signal: AbortSignal, onByte: () => void, report: (working: boolean | null) => void): Promise<void> {
  const response = await streamedRoute("/api/desktop/work", [], null, signal);
  if (!response.ok || response.headers.get("content-type") !== "application/octet-stream" || !response.body) return;
  const reader = response.body.getReader();
  for (let step = await reader.read(); !step.done; step = await reader.read()) {
    if (signal.aborted) return;
    onByte();
    const value = step.value.findLast((byte) => byte !== HEARTBEAT);
    if (value !== undefined) report(value === 1 ? true : value === 0 ? false : null);
  }
}

export const watchLocalWork: WatchWork = (report) => {
  const stopped = new AbortController();
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = FIRST_RETRY_MS;
  const connect = async () => {
    const connection = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      clearTimeout(deadline);
      deadline = setTimeout(() => connection.abort(), SILENCE_MS);
    };
    wait();
    await readWork(AbortSignal.any([stopped.signal, connection.signal]), wait, (working) => {
      if (working !== null) delay = FIRST_RETRY_MS;
      if (!stopped.signal.aborted) report(working);
    }).catch(() => undefined);
    clearTimeout(deadline);
    connection.abort();
    if (stopped.signal.aborted) return;
    report(null);
    retry = setTimeout(() => void connect(), delay);
    delay = Math.min(LONGEST_RETRY_MS, delay * 2);
  };
  void connect();
  return () => {
    stopped.abort();
    clearTimeout(retry);
  };
};
