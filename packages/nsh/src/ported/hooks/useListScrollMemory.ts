import * as React from "react";
import type { ScrollEvent, ScrollRef } from "nsh";

const MAX_KEYS = 200;
const offsets = new Map<string, number>();

function writeOffset(memory: Map<string, number>, key: string, top: number) {
  memory.delete(key);
  memory.set(key, top);
  if (memory.size > MAX_KEYS) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
}

function readOffset(memory: Map<string, number>, key: string) {
  const top = memory.get(key);
  if (top === undefined) return 0;
  writeOffset(memory, key, top);
  return top;
}

export const savedListScrollOffset = (key: string | null | undefined): number => (key ? offsets.get(key) ?? 0 : 0);

type ListScrollMemoryOptions = {
  ready?: boolean;
  memory?: Map<string, number>;
};

export function useListScrollMemory(
  key: string | null | undefined,
  { ready = true, memory = offsets }: ListScrollMemoryOptions = {},
) {
  const [node, ref] = React.useState<ScrollRef | null>(null);
  const restored = React.useRef<{ node: ScrollRef; key: string | null; memory: Map<string, number> } | null>(null);

  React.useLayoutEffect(() => {
    if (key === undefined || !node) return;
    const previous = restored.current;
    if (previous?.node === node && previous.key === key && previous.memory === memory) return;
    if (key !== null && !ready) return;
    restored.current = { node, key, memory };
    node.scrollTo({ y: key === null ? 0 : readOffset(memory, key), animated: false });
  }, [key, memory, node, ready]);

  const onScroll = React.useCallback(({ offset }: ScrollEvent) => {
    if (key === undefined || key === null || !ready || !node) return;
    const current = restored.current;
    if (current?.node === node && current.key === key && current.memory === memory) writeOffset(memory, key, offset.y);
  }, [key, memory, node, ready]);

  return { ref, onScroll };
}
