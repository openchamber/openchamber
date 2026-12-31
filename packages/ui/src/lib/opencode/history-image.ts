import type { FilePart, Part } from "./model"
import { attachmentBasename } from "@/lib/attachmentIdentity"
import { fileUrlPath, pathNoteByteSize, pathNoteText, SAVED_COPY_DETAIL, savedFileNoteText, VIDEO_EXTENSION } from "@/sync/attachment-files"

export const RASTER_IMAGE = /^image\/(?:png|jpe?g|gif|webp|avif|bmp|heic|heif|x-icon|vnd\.microsoft\.icon)$/i
const BASE64_CHUNK = 64 * 1024

function decodeChunk(encoded: string): Uint8Array<ArrayBuffer> {
  const bytes: typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> } = Uint8Array
  if (typeof bytes.fromBase64 === "function") return bytes.fromBase64(encoded)

  const binary = atob(encoded)
  const result = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i)
  return result
}

export function decodeHistoryImage(mime: string, base64: string): Blob | undefined {
  if (!RASTER_IMAGE.test(mime)) return undefined
  try {
    const chunks: Uint8Array<ArrayBuffer>[] = []
    for (let offset = 0; offset < base64.length; offset += BASE64_CHUNK) {
      chunks.push(decodeChunk(base64.slice(offset, offset + BASE64_CHUNK)))
    }
    return new Blob(chunks, { type: mime })
  } catch {
    return undefined
  }
}

export function compactHistoryFile(part: FilePart): FilePart {
  if (!RASTER_IMAGE.test(part.mime) || !part.url || part.url.slice(0, 5).toLowerCase() !== "data:") return part
  const comma = part.url.indexOf(",")
  if (comma < 0 || !/;base64$/i.test(part.url.slice(5, comma))) return part
  const inlineImage = decodeHistoryImage(part.mime, part.url.slice(comma + 1))
  return inlineImage ? { ...part, url: `inline-image:${part.id}`, inlineImage } : part
}

export function compactHistoryPart(part: Part): Part {
  if (part.type === "file") return compactHistoryFile(part)
  if (part.type !== "tool" || part.state?.status !== "completed" || !Array.isArray(part.state.attachments)) return part
  return { ...part, state: { ...part.state, attachments: part.state.attachments.map(compactHistoryFile) } }
}

export function historyPartImageBytes(part: Part): number {
  if (part.type === "file") return part.inlineImage?.size ?? 0
  if (part.type !== "tool" || part.state?.status !== "completed") return 0
  return part.state.attachments?.reduce((size, file) => size + (file.inlineImage?.size ?? 0), 0) ?? 0
}

export function readHistoryImage(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function diskVideoSize(file: FilePart, copy?: FilePart): number | undefined {
  if (!copy || !file.filename || !VIDEO_EXTENSION.test(file.filename)) return
  const path = fileUrlPath(file.url)
  if (!path) return
  const note = pathNoteText(copy.url)
  if (!note) return
  const sizeBytes = pathNoteByteSize(note)
  if (sizeBytes && note === savedFileNoteText(attachmentBasename(file.filename), path, SAVED_COPY_DETAIL, { sizeBytes })) return sizeBytes
}

export async function historyFilesForDraft(parts: readonly FilePart[]) {
  const files = []
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]
    if (!part.url) continue
    const size = diskVideoSize(part, parts[index + 1])
    if (size !== undefined) index++
    files.push({ part, size })
  }
  return Promise.all(files.map(async ({ part, size }) => ({
    url: part.inlineImage ? await readHistoryImage(part.inlineImage) : part.url,
    mimeType: part.mime,
    filename: part.filename ?? "attachment",
    ...(size !== undefined && { size }),
  })))
}
