import { batch, effect, untracked, type Accessor } from "nsh";
import type { MachineFeed, MachineUpdate } from "openchamber-native";

import { applyMachineHeadMark, applyNodeMarks, parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { getRuntimeApiBaseUrl, getRuntimeKey } from "./runtime-switch";

export type MachineSource = {
  feed: Accessor<MachineFeed>;
  refresh: () => Promise<number>;
};

type AskedRead = { state: "asked"; tick: number | null };
type FullRead = { state: "wanted" } | { state: "retry"; after: number } | AskedRead;

const sameBase = (left: string, right: string): boolean => {
  if (!URL.canParse(left) || !URL.canParse(right)) return false;
  const canonical = (base: string) => {
    const url = new URL(base);
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.href;
  };
  return canonical(left) === canonical(right);
};

const marksOf = (update: MachineUpdate) => {
  try {
    return parseNodeMarks(JSON.parse(update.marks)) ?? [];
  } catch {
    return null;
  }
};

const readChatsOf = (machineId: string) => {
  void useGlobalSessionsStore.getState().refreshSessionHead({ machineId }).catch(() => undefined);
};

function apply(update: MachineUpdate): void {
  if (update.kind === "failed") return;
  if (update.kind === "stream") {
    if (update.status === "connected" || update.status === "disconnected") useNodesStore.getState().noteStream(update.nodeId, update.status);
    return;
  }
  const marks = marksOf(update);
  if (marks === null) return;
  if (update.kind === "global") {
    const { nodes } = useNodesStore.getState();
    const listed = marks.filter((mark) => mark.state === "complete" && nodes.has(mark.id) && nodes.get(mark.id)?.state !== "complete");
    applyNodeMarks(marks);
    for (const mark of listed) readChatsOf(mark.id);
  }
  const head = update.kind === "head" ? marks.find((mark) => mark.id === update.nodeId) : undefined;
  if (head) applyMachineHeadMark(head);
}

export function bridgeMachines(source: MachineSource): void {
  let applied = 0;
  let chatsRead = 0;
  let owner = "";
  let joined = false;
  let full: FullRead | null = null;

  const askFull = (generation: string) => {
    const asked: AskedRead = { state: "asked", tick: null };
    full = asked;
    void source.refresh().then((tick) => {
      if (full !== asked || owner !== generation) return;
      if (tick === 0) {
        full = { state: "wanted" };
        return;
      }
      asked.tick = tick;
      take(untracked(source.feed));
    }, () => {
      if (full === asked) full = { state: "wanted" };
    });
  };

  const readChats = (items: readonly MachineUpdate[]) => {
    const machines = new Set(items.flatMap((update) => (update.kind === "head" && update.seq > chatsRead ? [update.nodeId] : [])));
    chatsRead = Math.max(chatsRead, items.at(-1)?.seq ?? 0);
    for (const machineId of machines) readChatsOf(machineId);
  };

  const take = (feed: MachineFeed) => {
    const base = untracked(getRuntimeApiBaseUrl);
    const generation = `${untracked(getRuntimeKey)}\n${base}`;
    if (!base || !sameBase(base, feed.base)) {
      owner = "";
      full = { state: "wanted" };
      return;
    }
    if (owner !== generation) {
      owner = generation;
      full = joined ? { state: "wanted" } : null;
      joined = true;
    }
    readChats(feed.items);
    let fresh = feed.items.filter((update) => update.seq > applied);
    if (full === null && fresh.length > 0 && fresh[0].seq !== applied + 1) full = { state: "wanted" };
    if (full?.state === "retry") {
      const after = full.after;
      if (feed.items.some((update) => update.seq > after)) full = { state: "wanted" };
    }
    if (full?.state === "wanted") askFull(generation);
    if (full !== null) {
      const tick = full.state === "asked" ? full.tick : null;
      if (tick === null) return;
      const answered = (kind: string) => feed.items.findIndex((update) => update.kind === kind && update.tick >= tick);
      const start = answered("global");
      if (start < 0) {
        if (answered("failed") >= 0) full = { state: "retry", after: feed.items[feed.items.length - 1].seq };
        else if (feed.settled >= tick) askFull(generation);
        return;
      }
      fresh = feed.items.slice(start);
      full = null;
    }
    if (fresh.length === 0) return;
    batch(() => {
      for (const update of fresh) apply(update);
    });
    applied = fresh[fresh.length - 1].seq;
  };

  effect(() => {
    const feed = source.feed();
    getRuntimeApiBaseUrl();
    getRuntimeKey();
    untracked(() => take(feed));
  });
}
