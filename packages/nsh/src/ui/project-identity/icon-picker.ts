import { cleanup, effect, Picker, signal, untracked } from "nsh";

import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";

const MAX_ICON_BYTES = 5 * 1024 * 1024;
const ICON_EXTENSIONS = ["png", "jpg", "jpeg", "svg"];

type IconMime = "image/png" | "image/jpeg" | "image/svg+xml";
type IconFile = { file: File; mime: IconMime; preview: string };
type IconPickResult = "picked" | "cancelled" | "unsupported" | "empty" | "tooLarge" | "unavailable";

function iconMime(type: string, name: string): IconMime | null {
  const mime = type.trim().toLowerCase();
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/svg+xml") return mime;
  const lowerName = name.toLowerCase();
  if (lowerName.endsWith(".png")) return "image/png";
  if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) return "image/jpeg";
  if (lowerName.endsWith(".svg")) return "image/svg+xml";
  return null;
}

export function createProjectIconPicker(projectId: () => string | null, imageFilterLabel: () => string) {
  const pending = signal<IconFile | null>(null);
  let pendingRuntimeIsCurrent: (() => boolean) | null = null;
  let generation = 0;
  let currentProjectId = untracked(projectId);
  const dropPending = () => {
    const item = untracked(pending);
    pending.set(null);
    if (item) URL.revokeObjectURL(item.preview);
  };
  const clear = () => {
    generation += 1;
    pendingRuntimeIsCurrent = null;
    dropPending();
  };
  effect(() => {
    const id = projectId();
    getRuntimeKey();
    if (id !== currentProjectId || (pending() && pendingRuntimeIsCurrent && !pendingRuntimeIsCurrent())) {
      currentProjectId = id;
      clear();
    }
  });
  cleanup(clear);

  const pick = async (): Promise<IconPickResult> => {
    const id = untracked(projectId);
    if (!id) return "cancelled";
    const token = ++generation;
    const sameRuntime = captureRuntimeInstance();
    const result = await Picker.pickFiles({
      multiple: false,
      maxSize: MAX_ICON_BYTES,
      filters: [{ name: untracked(imageFilterLabel), extensions: ICON_EXTENSIONS }],
    }).catch(() => null);
    if (token !== generation || id !== untracked(projectId) || !sameRuntime()) return "cancelled";
    if (!result) return "unavailable";
    const file = result[0];
    if (!file) return "cancelled";
    const mime = iconMime(file.type, file.name);
    if (!mime) return "unsupported";
    if (!Number.isFinite(file.size) || file.size <= 0) return "empty";
    if (file.status === "tooLarge") return "tooLarge";
    if (!file.file) return "unavailable";
    let preview: string;
    try {
      preview = URL.createObjectURL(file.file);
    } catch {
      return "unavailable";
    }
    const previous = untracked(pending);
    pendingRuntimeIsCurrent = sameRuntime;
    pending.set({ file: file.file, mime, preview });
    if (previous) URL.revokeObjectURL(previous.preview);
    return "picked";
  };
  return { pick, pending: () => pending(), clear };
}
