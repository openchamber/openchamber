import { Picker } from "nsh";

import type { IncomingFile } from "./attachments";

export async function pickComposerFiles(maxSize: number): Promise<{ files: IncomingFile[]; tooLarge?: string }> {
  const picked = await Picker.pickFiles({ multiple: true, maxSize }).catch(() => []);
  const files = picked.flatMap((file) => file.status === "read" && file.file
    ? [{ name: file.name, mimeType: file.type, size: file.size, file: file.file }]
    : []);
  return { files, tooLarge: picked.find((file) => file.status === "tooLarge")?.name };
}

export async function pickComposerPhoto(): Promise<IncomingFile[]> {
  const [picked] = await Picker.pickImages({ multiple: false, format: "current", capture: true }).catch(() => []);
  return picked ? [{ name: picked.file.name, mimeType: picked.file.type, size: picked.file.size, file: picked.file }] : [];
}
