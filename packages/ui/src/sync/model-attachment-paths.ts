import { attachmentBasename, attachmentWireName } from "@/lib/attachmentIdentity"
import { opencodeClient } from "@/lib/opencode/client"
import { findCatalogModel } from "@/lib/opencode/model"
import type { ModelMetadata } from "@/types"
import { probeVideoMetadata, type VideoMetadata } from "@/lib/video/metadata"
import type { AttachedFile } from "@/stores/types/sessionTypes"
import { useConfigStore } from "@/stores/useConfigStore"
import { useUIStore } from "@/stores/useUIStore"
import {
  attachmentByteSize, fileUrlPath, getAttachmentInputModality, isPathNoteDataUrl, MAX_DIRECT_VIDEO_BYTES,
  pathNoteText, PATH_NOTE_MEDIA_TYPE, SAVED_COPY_DETAIL, savedCopyNoteId, savedFileNoteName, savedFileNotePath, savedFileNoteText,
  VIDEO_EXTENSION, type AttachmentInputModality,
} from "./attachment-files"

type FilePart = { mime: string; url: string; filename: string; size?: number }

export { MAX_DIRECT_VIDEO_BYTES }

export const attachmentFilePart = (file: AttachedFile) => ({
  type: "file" as const,
  mime: file.mimeType,
  url: file.dataUrl,
  filename: attachmentWireName(file),
  size: file.size,
})

const videoPackages = new Set([
  "@opencode/ai/providers/google",
  "@opencode/ai/providers/google/interactions",
  "@opencode/ai/providers/google-vertex",
  "@opencode/ai/providers/google-vertex/gemini",
  "@opencode/ai/providers/google-vertex/interactions",
])
const videoProviders = new Set(["google", "google-vertex", "opencode", "opencode-go"])

export function isDirectVideoModel(model: ModelMetadata | undefined): boolean {
  if (!model?.modalities?.input?.some((input) => input.toLowerCase() === "video")) return false
  const provider = useConfigStore.getState().providers.find(({ id }) => id === model.providerId)
  const pkg = findCatalogModel(provider?.models, model.id)?.package ?? provider?.package
  return pkg ? videoPackages.has(pkg) : videoProviders.has(model.providerId)
}

export function canDeliverVideoDirectly(model: ModelMetadata | undefined, sizeBytes: number | undefined): boolean {
  return sizeBytes !== undefined && sizeBytes > 0 && sizeBytes <= MAX_DIRECT_VIDEO_BYTES && isDirectVideoModel(model)
}

export function directAttachmentInputs(model: ModelMetadata | undefined): string[] {
  const inputs = model?.modalities?.input ?? []
  return inputs.map((input) => input.toLowerCase()).filter((input) => input !== "video" || isDirectVideoModel(model))
}

export class AttachmentPathSaveError extends Error {
  readonly filenames: string[]

  readonly toastKey: "chat.chatInput.toast.imageCopySaveFailed" | "chat.chatInput.toast.textModelImageSaveFailed"

  constructor(filenames: string[], saveAll: boolean) {
    super(`Could not save ${filenames.join(", ")} for the agent to open`)
    this.name = "AttachmentPathSaveError"
    this.filenames = filenames
    this.toastKey = saveAll ? "chat.chatInput.toast.imageCopySaveFailed" : "chat.chatInput.toast.textModelImageSaveFailed"
  }
}

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif|tiff?)$/i
const AUDIO_EXTENSION = /\.(aac|flac|m4a|mp3|ogg|opus|wav|wma)$/i
const BINARY_EXTENSION = /\.(7z|bin|docx?|epub|gz|odp|ods|odt|pptx?|rar|tar|xls[xm]?|zip)$/i

const inputModality = (file: FilePart): AttachmentInputModality | undefined => {
  if (file.url.startsWith("file:")) {
    if (IMAGE_EXTENSION.test(file.filename)) return "image"
    if (/\.pdf$/i.test(file.filename)) return "pdf"
    if (AUDIO_EXTENSION.test(file.filename)) return "audio"
    if (VIDEO_EXTENSION.test(file.filename)) return "video"
    if (BINARY_EXTENSION.test(file.filename)) return undefined
  }
  return getAttachmentInputModality(file.mime)
}

const DELIVERABLE_MEDIA_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"])
const DELIVERABLE_MEDIA_EXTENSION = /\.(png|jpe?g|gif|webp|pdf)$/i

const isDeliverableMedia = (file: FilePart): boolean => (
  file.url.startsWith("file:")
    ? DELIVERABLE_MEDIA_EXTENSION.test(file.filename)
    : DELIVERABLE_MEDIA_MIME.has(file.mime.split(";", 1)[0].trim().toLowerCase())
)

const isUnreadableBinary = (file: FilePart): boolean => (
  file.url.startsWith("data:") || (file.url.startsWith("file:") && BINARY_EXTENSION.test(file.filename))
)

type Delivery = "file" | "path" | "file-and-path"

type SavedCopy = { path: string; text: string }

const deliveryOf = (file: FilePart, model: ModelMetadata | undefined, supported: Set<string> | null, saveAll: boolean): Delivery => {
  if (isPathNoteDataUrl(file.url)) return "file"
  const modality = inputModality(file)
  if (!modality) return isUnreadableBinary(file) ? "path" : "file"
  const listed = supported !== null && supported.has(modality)
  if (modality === "video") {
    const size = Math.max(file.size ?? 0, attachmentByteSize(file.url) ?? 0)
    return canDeliverVideoDirectly(model, size) ? "file-and-path" : "path"
  }
  if (modality === "audio" && listed) return "file-and-path"
  if (modality !== "text" && !isDeliverableMedia(file)) return "path"
  if (supported !== null && !listed) return "path"
  return saveAll && file.url.startsWith("data:") ? "file-and-path" : "file"
}

const decodeDataUrl = (url: string): Uint8Array<ArrayBuffer> | null => {
  const comma = url.indexOf(",")
  if (!url.startsWith("data:") || comma < 0) return null
  const payload = url.slice(comma + 1)
  try {
    if (!url.slice(0, comma).toLowerCase().endsWith(";base64")) return new TextEncoder().encode(decodeURIComponent(payload))
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

const UNREADABLE_DETAIL = "The model cannot read this attachment directly. Open the file with your tools if you need it."

const noteDataUrl = (text: string): string => (
  `data:${PATH_NOTE_MEDIA_TYPE};base64,${btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""))}`
)

const savedPath = async (
  file: FilePart,
  directory: string | null | undefined,
  isCurrentRuntime: () => boolean,
): Promise<{ path: string; video?: VideoMetadata } | null> => {
  const video = inputModality(file) === "video"
  const onDisk = fileUrlPath(file.url)
  if (onDisk) return { path: onDisk, video: video && file.size ? { sizeBytes: file.size } : undefined }
  const bytes = decodeDataUrl(file.url)
  if (!bytes) return null
  const metadata = video ? probeVideoMetadata(new Blob([bytes], { type: file.mime })) : undefined
  const results = await opencodeClient.writeOpenCodeTempFiles(
    directory,
    [{ filename: attachmentBasename(file.filename), bytes }],
    { isCurrentRuntime },
  ).catch((error: unknown) => {
    if (!isCurrentRuntime()) throw error
    return []
  })
  const [result] = results
  return result && "path" in result ? { path: result.path, video: await metadata } : null
}

const partsForModel = async <T extends FilePart>(
  selection: { providerID: string; modelID: string },
  files: T[],
  directory: string | null | undefined,
  isCurrentRuntime: () => boolean,
): Promise<Array<{ parts: T[]; copy?: SavedCopy }>> => {
  const saveAllAttachmentsAsFiles = useUIStore.getState().attachmentSaveMode === "all"
  const model = useConfigStore.getState().getModelMetadata(selection.providerID, selection.modelID)
  const input = model?.modalities?.input
  const supported = input ? new Set(input.map((modality) => modality.toLowerCase())) : null
  const noted = new Set<string>()
  const notedPaths = new Set<string>()
  for (const file of files) {
    if (!isPathNoteDataUrl(file.url)) continue
    noted.add(attachmentBasename(file.filename))
    const text = pathNoteText(file.url)
    const path = text && savedFileNotePath(text)
    if (path) notedPaths.add(path)
  }
  const reused = new Map<number, T>()
  const deliveries = files.map((file, index) => {
    const delivery = deliveryOf(file, model, supported, saveAllAttachmentsAsFiles)
    const copy = files[index + 1]
    if (delivery === "path" && copy && isPathNoteDataUrl(copy.url) && ["audio", "video"].includes(inputModality(file) ?? "")) {
      const text = pathNoteText(copy.url)
      const suffix = `\n${SAVED_COPY_DETAIL}\n`
      const diskPath = fileUrlPath(file.url)
      if (text?.endsWith(suffix) && savedFileNoteName(text) === attachmentBasename(file.filename)
        && (!diskPath || savedFileNotePath(text) === diskPath)) {
        reused.set(index, { ...copy, url: noteDataUrl(`${text.slice(0, -suffix.length)}\n${UNREADABLE_DETAIL}\n`) })
        return "file"
      }
    }
    if (delivery !== "file-and-path") return delivery
    const path = fileUrlPath(file.url)
    const hasCopy = path ? notedPaths.has(path) : noted.has(attachmentBasename(file.filename))
    return hasCopy ? "file" : delivery
  })
  const paths = await Promise.all(files.map((file, index) => (
    deliveries[index] === "file" ? Promise.resolve(undefined) : savedPath(file, directory, isCurrentRuntime)
  )))
  const failed = files.flatMap((file, index) => (
    deliveries[index] !== "file" && paths[index] === null ? [attachmentBasename(file.filename)] : []
  ))
  if (failed.length > 0) throw new AttachmentPathSaveError(failed, saveAllAttachmentsAsFiles)
  return files.map((file, index) => {
    if (reused.has(index - 1)) return { parts: [] }
    const saved = paths[index]
    if (!saved) return { parts: [reused.get(index) ?? file] }
    const { path, video } = saved
    const name = attachmentBasename(file.filename)
    if (deliveries[index] === "path") {
      return { parts: [{ ...file, mime: "text/plain", url: noteDataUrl(savedFileNoteText(name, path, UNREADABLE_DETAIL, video)) }] }
    }
    const copy = { path, text: savedFileNoteText(name, path, SAVED_COPY_DETAIL, video) }
    return { parts: [file, { ...file, mime: "text/plain", url: noteDataUrl(copy.text) }], copy }
  })
}

export const filesForModel = async <T extends FilePart>(
  model: { providerID: string; modelID: string },
  files: T[],
  directory: string | null | undefined,
  isCurrentRuntime: () => boolean,
): Promise<T[]> => {
  const converted = await partsForModel(model, files, directory, isCurrentRuntime)
  return converted.flatMap(({ parts }) => parts)
}

export const attachedFilesForModel = async (
  model: { providerID: string; modelID: string },
  files: AttachedFile[],
  directory: string | null | undefined,
  isCurrentRuntime: () => boolean,
): Promise<AttachedFile[]> => {
  const parts = files.map(attachmentFilePart)
  const converted = await partsForModel(model, parts, directory, isCurrentRuntime)
  return files.flatMap((file, index): AttachedFile[] => {
    const { parts: [sent], copy } = converted[index]
    if (!sent) return []
    if (sent !== parts[index]) {
      return [{ ...file, mimeType: sent.mime, dataUrl: sent.url, original: { mimeType: file.mimeType, dataUrl: file.dataUrl } }]
    }
    if (!copy) return [file]
    const note = new File([copy.text], file.filename, { type: "text/plain" })
    return [file, {
      id: savedCopyNoteId(file.id),
      file: note,
      dataUrl: noteDataUrl(copy.text),
      mimeType: "text/plain",
      filename: file.filename,
      size: getAttachmentInputModality(file.mimeType) === "video" ? file.size : note.size,
      source: "local",
      agentPath: copy.path,
      serverPath: copy.path,
    }]
  })
}
