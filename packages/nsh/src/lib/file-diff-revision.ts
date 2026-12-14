import type { FileEntry } from "@/components/views/diffView/types";

export function fileDiffRevision(file: FileEntry, contentRevision: number): string {
  return JSON.stringify([contentRevision, file.index, file.working_dir, file.previousPath, file.insertions, file.deletions]);
}
