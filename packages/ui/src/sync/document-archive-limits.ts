import type { UnzipFileInfo, Unzipped } from "fflate"

const MAX_ARCHIVE_ENTRIES = 5_000

export class AttachmentLimitError extends Error {
  override name = "AttachmentLimitError"
}

export type ArchiveLimits = { archive: number; uncompressed: number; entry: number; xmlEntry: number }

export const normalizeArchivePath = (path: string): string | undefined => {
  const segments: string[] = []
  for (const segment of path.replace(/\\/g, "/").split("/")) {
    if (!segment || segment === ".") continue
    if (segment === "..") {
      if (segments.length === 0) return
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return segments.join("/")
}

export const isControlCharacter = (character: string): boolean => {
  const code = character.charCodeAt(0)
  return code <= 0x1F || code === 0x7F
}

const hasControlCharacters = (value: string): boolean => Array.from(value).some(isControlCharacter)

export const createArchiveEntryValidator = (limits: ArchiveLimits) => {
  let entries = 0
  let uncompressedBytes = 0

  return (info: UnzipFileInfo): void => {
    entries += 1
    uncompressedBytes += info.originalSize
    if (entries > MAX_ARCHIVE_ENTRIES) throw new AttachmentLimitError("Document contains too many files")
    if (info.originalSize > limits.entry) throw new AttachmentLimitError("Document contains an oversized file")
    if (/\.(?:xml|rels)$/i.test(info.name) && info.originalSize > limits.xmlEntry) {
      throw new AttachmentLimitError("Document contains XML that is too large to process safely")
    }
    if (uncompressedBytes > limits.uncompressed) throw new AttachmentLimitError("Document expands beyond its safety limit")
    const normalized = normalizeArchivePath(info.name)
    const canonicalName = info.name.endsWith("/") ? info.name.slice(0, -1) : info.name
    if (
      !normalized
      || normalized !== canonicalName
      || info.name.includes("\\")
      || /^[a-z]:/i.test(info.name)
      || hasControlCharacters(info.name)
    ) {
      throw new Error("Document contains an unsafe file path")
    }
  }
}

export const validateExtractedArchive = (archive: Unzipped, limits: ArchiveLimits): void => {
  let uncompressedBytes = 0
  for (const [path, bytes] of Object.entries(archive)) {
    uncompressedBytes += bytes.byteLength
    if (bytes.byteLength > limits.entry) throw new AttachmentLimitError("Document contains an oversized file")
    if (/\.(?:xml|rels)$/i.test(path) && bytes.byteLength > limits.xmlEntry) {
      throw new AttachmentLimitError("Document contains XML that is too large to process safely")
    }
    if (uncompressedBytes > limits.uncompressed) throw new AttachmentLimitError("Document expands beyond its safety limit")
  }
}
