import { formatFileSize } from "@/lib/fileSize"
import type { VideoMetadata } from "@/lib/video/metadata"
import type { AttachedFile } from "@/stores/types/sessionTypes"
import { fileReferenceNoteText, PATH_NOTE_MEDIA_TYPE, SAVED_COPY_DETAIL, savedFileNoteText } from "./attachment-files"

export const readFileAsDataUrl = (file: File, mime: string): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => {
    const value = typeof reader.result === "string" ? reader.result : ""
    const commaIndex = value.indexOf(",")
    resolve(commaIndex === -1 ? value : `data:${mime};base64,${value.slice(commaIndex + 1)}`)
  }
  reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"))
  reader.onabort = () => reject(new Error("File read aborted"))
  reader.readAsDataURL(file)
})

export const prepareFileReference = async (file: File, path: string, video?: VideoMetadata): Promise<AttachedFile> => {
  const note = new File([fileReferenceNoteText(path, formatFileSize(file.size), video)], file.name, { type: "text/plain" })
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file: note,
    dataUrl: await readFileAsDataUrl(note, PATH_NOTE_MEDIA_TYPE),
    mimeType: "text/plain",
    filename: file.name,
    size: file.size,
    source: "local",
    agentPath: path,
    serverPath: path,
  }
}

export function heldFileReference(file: AttachedFile, reference: AttachedFile): AttachedFile {
  return {
    ...reference,
    id: file.id,
    filename: file.filename,
    sourceDocumentId: file.sourceDocumentId,
    ...(file.dataUrl && { original: { mimeType: file.mimeType, dataUrl: file.dataUrl, saveOnSend: true } }),
  }
}

export const prepareSavedCopyNote = async (attached: AttachedFile, path: string, video?: VideoMetadata): Promise<AttachedFile> => {
  const note = new File(
    [savedFileNoteText(attached.filename, path, SAVED_COPY_DETAIL, video)],
    attached.filename,
    { type: "text/plain" },
  )
  return {
    id: `${attached.id}-saved-copy`,
    sourceDocumentId: attached.sourceDocumentId,
    file: note,
    dataUrl: await readFileAsDataUrl(note, PATH_NOTE_MEDIA_TYPE),
    mimeType: "text/plain",
    filename: attached.filename,
    size: video?.sizeBytes ?? note.size,
    source: "local",
    agentPath: path,
    serverPath: path,
  }
}
