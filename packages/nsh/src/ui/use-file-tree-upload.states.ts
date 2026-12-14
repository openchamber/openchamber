export const uploadUnit = "use-file-tree-upload";
export const uploadRoot = "/workspace";
export const uploadDirectory = "/workspace/documents/";
export const uploadNames = ["existing.txt", "notes.md"];
export const uploadPendingNames = ["pending-1.txt", "pending-2.txt", "pending-3.txt", "pending-4.txt"];
export const uploadParts = ["popup", "header", "title", "description", "files", "file-1", "file-2", "footer", "cancel", "replace"] as const;

type UploadError = "already-exists" | "too-large" | "os-permission" | "outside-workspace" | "not-found";
type FileResult = UploadError | "success" | "busy" | "unknown" | "unsuccessful";
type Entry = { name: string; result: FileResult; maxBytes?: number };

type UploadState = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  directory: string;
  initial: Entry[];
  busy?: boolean;
  unavailable?: boolean;
  bottomSheet?: boolean;
};

const conflicts: Entry[] = uploadNames.map((name) => ({ name, result: "already-exists" }));
const cases: Entry[] = [
  { name: "clip.mp4", result: "too-large", maxBytes: 104857600 },
  { name: "read-only.txt", result: "os-permission" },
  { name: "outside.txt", result: "outside-workspace" },
  { name: "missing.txt", result: "not-found" },
  { name: "forbidden.txt", result: "unknown" },
  { name: "incomplete.txt", result: "unsuccessful" },
];

const frame = { width: 1280, height: 800, locale: "en", direction: "ltr", directory: uploadDirectory } as const;

export const fileTreeUploadStates: readonly UploadState[] = [
  { ...frame, id: uploadUnit, initial: conflicts },
  { ...frame, id: `${uploadUnit}-idle`, initial: [] },
  { ...frame, id: `${uploadUnit}-unavailable`, initial: [], unavailable: true },
  { ...frame, id: `${uploadUnit}-loading`, initial: [], busy: true },
  { ...frame, id: `${uploadUnit}-disabled`, initial: conflicts, busy: true },
  { ...frame, id: `${uploadUnit}-success`, initial: [{ name: "saved.txt", result: "success" }] },
  { ...frame, id: `${uploadUnit}-partial`, initial: [...conflicts, { name: "saved.txt", result: "success" }] },
  { ...frame, id: `${uploadUnit}-batch-single`, initial: cases.slice(0, 4) },
  { ...frame, id: `${uploadUnit}-batch-plural`, initial: cases },
  { ...frame, id: `${uploadUnit}-unnamed`, initial: [{ name: "", result: "unknown" }] },
  ...cases.map((entry) => ({ ...frame, id: `${uploadUnit}-${entry.result}`, initial: [entry] })),
  { ...frame, id: `${uploadUnit}-too-large-no-limit`, initial: [{ name: "clip.mp4", result: "too-large" }] },
  { ...frame, id: `${uploadUnit}-invalid`, initial: [{ name: "../escape.txt", result: "unknown" }] },
  {
    ...frame,
    id: `${uploadUnit}-narrow`,
    width: 390,
    directory: "/workspace/quarterly-reports/review",
    initial: [{ name: "quarterly-report-for-all-active-projects-and-archived-workspaces-final-revision.txt", result: "already-exists" }],
  },
  { ...frame, id: `${uploadUnit}-phone`, width: 390, bottomSheet: true, initial: conflicts },
  {
    ...frame,
    id: `${uploadUnit}-rtl`,
    locale: "ar",
    direction: "rtl",
    directory: "/workspace/المستندات",
    initial: [{ name: "نتائج-المشروع.txt", result: "already-exists" }, ...conflicts],
  },
  {
    ...frame,
    id: `${uploadUnit}-overflow`,
    initial: Array.from({ length: 10 }, (_, index) => ({ name: `file-${index + 1}.txt`, result: "already-exists" })),
  },
];

export function uploadStateOf(id: string) {
  return fileTreeUploadStates.find((state) => state.id === id) ?? fileTreeUploadStates[0];
}

export async function uploadFixtureResult(
  state: UploadState,
  path: string,
  name: string,
  overwrite: boolean,
  makeError: (reason: UploadError | "unknown", maxBytes?: number) => Error,
): Promise<{ success: boolean; path: string }> {
  const entry = state.initial.find((file) => file.name === name);
  const result = state.busy && uploadPendingNames.includes(name) ? "busy" : entry?.result ?? "already-exists";
  switch (result) {
    case "busy":
      return new Promise(() => {});
    case "success":
      return { success: true, path };
    case "unsuccessful":
      return { success: false, path };
    case "already-exists":
      if (overwrite) return { success: true, path };
      throw makeError(result);
    default:
      throw makeError(result, entry?.maxBytes);
  }
}
