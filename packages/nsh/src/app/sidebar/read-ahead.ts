import { untracked, type Accessor } from "nsh";

import { isDirectoryOffline } from "@/lib/locations/liveness";

export type ReadAheadTarget = { id: string; directory: string | null | undefined };

export type ReadOnPress = (target: ReadAheadTarget) => void;

export function readOnPress(input: {
  current: Accessor<string | null>;
  read: (sessionId: string) => Promise<void>;
}): ReadOnPress {
  const reading = new Set<string>();
  return ({ id, directory }) => {
    if (!directory || reading.has(id) || id === untracked(input.current) || isDirectoryOffline(directory)) return;
    reading.add(id);
    void input.read(id).catch(() => undefined).finally(() => reading.delete(id));
  };
}
