import { signal } from "nsh";

import { captureRuntimeInstance } from "../state/runtime-switch";
import { toast } from "./toast";

const UNDO_WINDOW_MS = 5000;

type Pending = { toasterId: string | undefined; toastId: string | null; deadline: number; message: string; undoLabel: string; undo: () => void };

const pendingKeys = new Map<string, Pending>();
const pending = signal<ReadonlySet<string>>(new Set());

const publish = () => pending.set(new Set(pendingKeys.keys()));

export const pendingKnowledgeDeletes = (): ReadonlySet<string> => pending();

const showUndo = (entry: Pending) => {
  entry.toastId = toast.message(entry.message, {
    duration: Math.max(0, entry.deadline - Date.now()),
    toasterId: entry.toasterId,
    action: { label: entry.undoLabel, onClick: entry.undo },
  });
};

export function scheduleKnowledgeDelete(request: {
  key: string;
  message: string;
  undoLabel: string;
  run: () => Promise<boolean>;
  onFailure: () => void;
  undoWindowMs?: number;
  toasterId?: string;
}): void {
  const { key, message, undoLabel, run, onFailure, undoWindowMs = UNDO_WINDOW_MS, toasterId } = request;
  if (pendingKeys.has(key)) return;

  const runtimeIsCurrent = captureRuntimeInstance();
  let settled = false;
  const timer = setTimeout(() => {
    settled = true;
    const entry = pendingKeys.get(key);
    if (entry?.toastId) toast.dismiss(entry.toastId, entry.toasterId);
    if (!runtimeIsCurrent()) {
      pendingKeys.delete(key);
      publish();
      return;
    }
    void run().catch(() => false).then((ok) => {
      pendingKeys.delete(key);
      publish();
      if (!ok) onFailure();
    });
  }, undoWindowMs);
  const entry: Pending = {
    toasterId,
    toastId: null,
    deadline: Date.now() + undoWindowMs,
    message,
    undoLabel,
    undo: () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pendingKeys.delete(key);
      publish();
    },
  };
  pendingKeys.set(key, entry);
  publish();
  showUndo(entry);
}

export function moveKnowledgeDeleteToasts(fromToasterId: string, toToasterId: string | undefined): void {
  for (const entry of pendingKeys.values()) {
    if (entry.toasterId !== fromToasterId) continue;
    if (entry.toastId) toast.dismiss(entry.toastId, entry.toasterId);
    entry.toasterId = toToasterId;
    showUndo(entry);
  }
}
