
import { create } from "zustand"
import type { AttachIssueRequest } from '@openchamber/sdk'
import type { AttachedFile } from "@/stores/types/sessionTypes"
import type { SyntheticContextPart } from "./synthetic-context-part"
import { isSameComposerAddress, type ComposerAddress } from "./composer-address"
import { keepFromBefore } from "./start-chat"
import {
  attachmentByteSize,
  fileReferenceNoteText,
  getAttachmentInputModality,
  HeicConversionError,
  inspectTextContent,
  isDocumentAttachmentFilename,
  MAX_DIRECT_VIDEO_BYTES,
  PATH_NOTE_MEDIA_TYPE,
  prepareAttachmentFile,
  prepareAttachmentFiles,
  SAVED_COPY_DETAIL,
  savedFileNoteText,
  VIDEO_EXTENSION,
  withRestoredPathNoteMarker,
} from "./attachment-files"
import { preparationFailure, readFileAsDataUrl } from "./attachment-read"
import { probeVideoMetadata, type VideoMetadata } from "@/lib/video/metadata"
import { getChatDraftIdentityKey, subscribeChatDraftDeletion, type ChatDraftIdentity } from "@/lib/chatDraftPersistence"
import { isElectronShell, pathForDroppedFile } from "@/lib/desktop"
import { discardWindowAttachmentDraft, readWindowAttachmentDraft, saveWindowAttachmentDrafts, type WindowAttachmentEdit } from "./windowAttachmentDrafts"
import { assignFileAttachmentFilenames, attachmentBasename } from "@/lib/attachmentIdentity"
import { formatFileSize } from "@/lib/fileSize"
import { formatMessage, useI18nStore } from "@/lib/i18n/store"
import type { RejectedSharedFile } from "@/lib/nativeSharedFiles"
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client"
import { captureRuntimeInstance } from "@/lib/runtime-switch"

const FILE_URI_PREFIX = "file://"
export const MAX_INLINE_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const MAX_SAVED_ATTACHMENT_BYTES = 100 * 1024 * 1024
const MAX_ATTACHMENT_PREPARATION_ATTEMPTS = 3
const INTAKE_REDACTED_FILENAME = /\.(har|ipynb)$/i
const pendingVSCodeSelectionKeys = new Set<string>()
let attachmentReadGeneration = 0
const heldSavesInFlight = new Map<string | null, Promise<string[]>>()

const attachedFilesFor = (state: InputState, target?: ChatDraftIdentity | null): AttachedFile[] => {
  if (!target) return state.attachedFiles
  const key = getChatDraftIdentityKey(target)
  return key === state.attachmentDraftKey ? state.attachedFiles : state.attachmentDrafts.get(key) ?? []
}

const appendAttachedFiles = (state: InputState, files: AttachedFile[], target?: ChatDraftIdentity | null): Partial<InputState> => {
  const appended = [...attachedFilesFor(state, target), ...files]
  if (!target) return { attachedFiles: appended }
  const key = getChatDraftIdentityKey(target)
  if (key === state.attachmentDraftKey) return { attachedFiles: appended }
  const drafts = new Map(state.attachmentDrafts)
  drafts.set(key, appended)
  return { attachmentDrafts: drafts }
}

const encodeFilePath = (filepath: string): string => {
  let normalized = filepath.replace(/\\/g, "/")
  if (/^[A-Za-z]:/.test(normalized)) {
    normalized = `/${normalized}`
  }
  return normalized
    .split("/")
    .map((segment, index) => {
      if (index === 1 && /^[A-Za-z]:$/.test(segment)) return segment
      return encodeURIComponent(segment)
    })
    .join("/")
}

const toFileUrl = (filepath: string): string => {
  const normalized = filepath.replace(/\\/g, "/").trim()
  if (normalized.toLowerCase().startsWith(FILE_URI_PREFIX)) {
    return normalized
  }
  return `${FILE_URI_PREFIX}${encodeFilePath(normalized)}`
}

const getVSCodeSelectionKey = (path: string, filename: string): string => `${path}\u0000${filename}`

export const vscodeFileAttachment = (id: string, path: string, filename: string, size: number): AttachedFile => {
  const video = VIDEO_EXTENSION.test(filename)
  const note = size > (video ? MAX_DIRECT_VIDEO_BYTES : MAX_INLINE_ATTACHMENT_BYTES)
    ? fileReferenceNoteText(path, formatFileSize(size), video ? { sizeBytes: size } : undefined)
    : null
  return {
    id,
    file: new File(note ? [note] : [], filename, { type: "text/plain" }),
    dataUrl: note ? `data:${PATH_NOTE_MEDIA_TYPE};base64,${btoa(String.fromCharCode(...new TextEncoder().encode(note)))}` : toFileUrl(path),
    mimeType: "text/plain",
    filename,
    size,
    source: "vscode",
    vscodePath: path,
    vscodeSource: "file",
  }
}

const hasGeneratedFilenameCollision = (filenames: string[], attachedFiles: AttachedFile[]): boolean => {
  if (filenames.length === 0) return false
  const attachedFilenames = new Set(attachedFiles.map((attachment) => attachment.filename.toLowerCase()))
  return filenames.some((filename) => attachedFilenames.has(filename.toLowerCase()))
}

export const prepareLocalAttachments = async (
  file: File,
  reservedFilenames: Iterable<string> = [],
): Promise<AttachedFile[] | undefined> => {
  const preparedOrPending = prepareAttachmentFiles(file, reservedFilenames)
  const preparedFiles = preparedOrPending instanceof Promise ? await preparedOrPending : preparedOrPending
  if (!preparedFiles || preparedFiles.length === 0) return

  const agentPath = pathForDroppedFile(file) ?? undefined

  const sourceDocumentId = preparedFiles.length > 1
    ? `${Date.now()}-${Math.random().toString(36).slice(2)}`
    : undefined
  const attachedFiles: AttachedFile[] = []
  for (const prepared of preparedFiles) {
    const dataUrl = await readFileAsDataUrl(prepared.file, prepared.mimeType)
    if (!dataUrl) return
    const attached: AttachedFile = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file: prepared.file,
      dataUrl,
      mimeType: prepared.mimeType,
      filename: prepared.file.name,
      size: prepared.file.size,
      source: "local",
      sourceDocumentId,
    }
    if (agentPath && attachedFiles.length === 0 && !INTAKE_REDACTED_FILENAME.test(file.name)) {
      attached.agentPath = agentPath
      attached.filename = file.name
    }
    attachedFiles.push(attached)
  }
  return attachedFiles
}

const prepareBinaryAttachment = async (file: File, inline = true): Promise<AttachedFile> => {
  const mimeType = file.type.split(";", 1)[0]?.trim() || "application/octet-stream"
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file,
    dataUrl: inline ? await readFileAsDataUrl(file, mimeType) : "",
    mimeType,
    filename: file.name,
    size: file.size,
    source: "local",
  }
}

const prepareFileReference = async (file: File, path: string, video?: VideoMetadata): Promise<AttachedFile> => {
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

const prepareSavedCopyNote = async (attached: AttachedFile, path: string, video?: VideoMetadata): Promise<AttachedFile> => {
  const note = new File(
    [savedFileNoteText(attached.filename, path, SAVED_COPY_DETAIL, video)],
    attached.filename,
    { type: "text/plain" },
  )
  return {
    id: `${attached.id}-saved-copy`,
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

type HeldSaveOptions = {
  signal?: AbortSignal
  onProgress?: (file: AttachedFile, loaded: number) => void
  mediaInputs?: readonly string[]
}

const saveHeldFiles = async (
  get: () => InputState,
  target: ChatDraftIdentity | null,
  directory: string | undefined,
  sentIds: ReadonlySet<string>,
  { signal, onProgress, mediaInputs }: HeldSaveOptions = {},
): Promise<string[]> => {
  const isCurrentRuntime = captureRuntimeInstance()
  const held = attachedFilesFor(get(), target).filter((file) => sentIds.has(file.id) && (file.saveOnSend || file.saveCopyOnSend))
  const failed: string[] = []
  const replacements = new Map<string, AttachedFile[]>()
  for (const file of held) {
    signal?.throwIfAborted()
    onProgress?.(file, 0)
    try {
      const modality = getAttachmentInputModality(file.mimeType)
      const metadata = modality === "video" ? probeVideoMetadata(file.file) : undefined
      const [result] = await opencodeClient.writeOpenCodeTempFiles(directory, [
        { filename: file.filename, bytes: file.file },
      ], { isCurrentRuntime, signal, onProgress: (loaded) => onProgress?.(file, loaded) })
      if (!result || "error" in result) throw result?.error
      const { path } = result
      const video = await metadata
      signal?.throwIfAborted()
      const limit = modality === "video" ? MAX_DIRECT_VIDEO_BYTES : MAX_INLINE_ATTACHMENT_BYTES
      const sendMedia = file.size <= limit && (modality === "video" || modality === "audio") && mediaInputs?.includes(modality)
      if (file.saveCopyOnSend || sendMedia) {
        const { saveOnSend: _reference, saveCopyOnSend: _copy, ...sent } = file
        if (!sent.dataUrl) sent.dataUrl = await readFileAsDataUrl(file.file, file.mimeType)
        replacements.set(file.id, [sent, await prepareSavedCopyNote(file, path, video)])
      } else {
        replacements.set(file.id, [{
          ...await prepareFileReference(file.file, path, video),
          id: file.id,
          filename: file.filename,
          ...(file.dataUrl && { original: { mimeType: file.mimeType, dataUrl: file.dataUrl, saveOnSend: true } }),
        }])
      }
    } catch (error) {
      signal?.throwIfAborted()
      if (error instanceof OpencodeApiError && error.status === 413) throw error
      failed.push(file.filename)
    }
  }
  signal?.throwIfAborted()
  const files = attachedFilesFor(get(), target)
  if (!failed.length && isCurrentRuntime() && files.some((file) => replacements.has(file.id))) {
    get().setAttachedFiles(files.flatMap((file) => replacements.get(file.id) ?? [file]), target ?? undefined)
  }
  return failed
}

const isSameVSCodeActiveEditorFile = (a: VSCodeActiveEditorFile | null, b: VSCodeActiveEditorFile | null): boolean => {
  if (a === b) return true
  if (!a || !b) return false
  return a.filePath === b.filePath
    && a.fileName === b.fileName
    && a.relativePath === b.relativePath
    && a.fileSize === b.fileSize
    && a.selection?.startLine === b.selection?.startLine
    && a.selection?.endLine === b.selection?.endLine
    && a.selection?.text === b.selection?.text
}

export type { SyntheticContextPart }

type PendingBtwComposerRequest = {
  parentSessionId: string
  text: string
}

export type VSCodeActiveEditorFile = {
  filePath: string
  fileName: string
  relativePath: string
  fileSize: number | null
  selection: { startLine: number; endLine: number; text: string } | null
}

export type PendingDraftContent = {
  draftId: number
  files: File[]
  text: string | null
  rejected: RejectedSharedFile[]
  accept?: () => void
}

export type AddAttachedFileOptions = {
  shared?: boolean
  saveOnSend?: "reference" | "copy"
  signal?: AbortSignal
  nativePath?: string
}

export type PendingInputMode = "replace" | "append" | "append-inline" | "slash-command"

export type InputState = {
  pendingComposerRestore: {
    target: ChatDraftIdentity
    text: string
    files: Array<RestoredAttachment>
  } | null
  consumePendingComposerRestore: (target: ChatDraftIdentity | null) => InputState["pendingComposerRestore"]
  pendingInputText: string | null
  pendingInputMode: PendingInputMode
  pendingInputTarget: string | null
  pendingSessionRestores: Map<string, string>
  setPendingSessionRestore: (sessionId: string, text: string | null) => void
  consumePendingSessionRestore: (sessionId: string) => string | null
  pendingSyntheticParts: SyntheticContextPart[] | null
  pinnedSyntheticParts: Map<string, SyntheticContextPart[]>
  pendingPresetSubmit: { text: string; type: "command" | "skill" } | null
  pendingDraftSubmit: { draftId: number; text: string } | null
  pendingDraftContent: PendingDraftContent | null
  pendingDraftDictation: { draftId: number } | null
  pendingGuestIssue: AttachIssueRequest | null
  pendingGuestIssueTarget: string | null
  pendingBtwComposerRequest: PendingBtwComposerRequest | null
  attachedFiles: AttachedFile[]
  attachmentDraftKey: string | null
  attachmentDrafts: Map<string, AttachedFile[]>
  composerAddress: ComposerAddress | null
  setComposerAddress: (address: ComposerAddress | null) => void
  selectAttachmentDraft: (target: ChatDraftIdentity | null) => void
  restoreAttachedFiles: (files: AttachedFile[], target: ChatDraftIdentity | null) => void
  moveAttachedFiles: (from: ChatDraftIdentity | null, to: ChatDraftIdentity | null) => void
  activeEditorFile: VSCodeActiveEditorFile | null

  setPendingInputText: (text: string | null, mode?: PendingInputMode, target?: string | null) => void
  consumePendingInputText: (target?: string | null) => { text: string; mode: PendingInputMode } | null
  requestPresetSubmit: (text: string, type: "command" | "skill") => void
  consumePendingPresetSubmit: () => { text: string; type: "command" | "skill" } | null
  requestDraftSubmit: (draftId: number, text: string) => void
  consumePendingDraftSubmit: (draftId: number | null) => string | null
  requestDraftContent: (draftId: number, content: { files: File[]; text?: string | null; rejected?: RejectedSharedFile[]; accept?: () => void }) => void
  consumePendingDraftContent: (draftId: number | null) => Omit<PendingDraftContent, "draftId"> | null
  requestDraftDictation: (draftId: number) => void
  consumePendingDraftDictation: (draftId: number) => boolean
  setPendingGuestIssue: (issue: AttachIssueRequest | null, target?: string | null) => void
  consumePendingGuestIssue: (target?: string | null) => AttachIssueRequest | null
  requestBtwComposer: (request: PendingBtwComposerRequest) => void
  consumePendingBtwComposerRequest: (parentSessionId: string | null) => PendingBtwComposerRequest | null
  setPendingSyntheticParts: (parts: SyntheticContextPart[] | null, target?: string | null) => void
  consumePendingSyntheticParts: (target?: string | null, only?: readonly SyntheticContextPart[]) => SyntheticContextPart[] | null
  getPendingSyntheticParts: (target?: string | null) => SyntheticContextPart[] | null
  addAttachedFile: (
    file: File,
    target?: ChatDraftIdentity | null,
    onAttached?: (files: readonly AttachedFile[]) => void,
    options?: AddAttachedFileOptions,
  ) => Promise<boolean>
  saveAttachmentsHeldForSend: (target: ChatDraftIdentity | null, directory: string | undefined, sentIds: ReadonlySet<string>, options?: HeldSaveOptions) => Promise<string[]>
  removeAttachedFile: (id: string) => void
  getAttachedFiles: (target?: ChatDraftIdentity | null) => AttachedFile[]
  setAttachedFiles: (files: AttachedFile[], target?: ChatDraftIdentity | null) => void
  clearAttachedFiles: (target?: ChatDraftIdentity | null) => void
  addVSCodeFileAttachment: (path: string, name: string, fileSize: number | null) => void
  addVSCodeSelectionAttachment: (path: string, file: File) => Promise<void>
  setActiveEditorFile: (file: VSCodeActiveEditorFile | null) => void
  addRestoredAttachment: (file: RestoredAttachment, target?: ChatDraftIdentity | null) => void
}

type RestoredAttachment = { url: string; mimeType: string; filename: string; size?: number; draftAttachmentId?: string }

export const useInputStore = create<InputState>()((set, get) => ({
  pendingComposerRestore: null,
  consumePendingComposerRestore: (target) => {
    const pending = get().pendingComposerRestore
    if (!pending || !target || getChatDraftIdentityKey(pending.target) !== getChatDraftIdentityKey(target)) return null
    set({ pendingComposerRestore: null })
    return pending
  },
  pendingInputText: null,
  pendingInputMode: "replace",
  pendingInputTarget: null,
  pendingSessionRestores: new Map(),
  setPendingSessionRestore: (sessionId, text) => {
    const restores = new Map(get().pendingSessionRestores)
    if (text === null) restores.delete(sessionId)
    else restores.set(sessionId, text)
    set({ pendingSessionRestores: restores })
  },
  consumePendingSessionRestore: (sessionId) => {
    const text = get().pendingSessionRestores.get(sessionId) ?? null
    if (text !== null) get().setPendingSessionRestore(sessionId, null)
    return text
  },
  pendingSyntheticParts: null,
  pinnedSyntheticParts: new Map(),
  pendingPresetSubmit: null,
  pendingDraftSubmit: null,
  pendingDraftContent: null,
  pendingDraftDictation: null,
  pendingGuestIssue: null,
  pendingGuestIssueTarget: null,
  pendingBtwComposerRequest: null,
  attachedFiles: [],
  attachmentDraftKey: null,
  attachmentDrafts: new Map(),
  composerAddress: null,
  setComposerAddress: (address) => {
    if (isSameComposerAddress(get().composerAddress, address)) return
    set({ composerAddress: address })
  },
  selectAttachmentDraft: (target) => {
    const key = target ? getChatDraftIdentityKey(target) : null
    const state = get()
    if (key === state.attachmentDraftKey) return
    const drafts = new Map(state.attachmentDrafts)
    if (state.attachmentDraftKey) {
      if (state.attachedFiles.length) drafts.set(state.attachmentDraftKey, state.attachedFiles)
      else drafts.delete(state.attachmentDraftKey)
    }
    const files = key ? (drafts.get(key) ?? (state.attachmentDraftKey === null ? state.attachedFiles : [])) : []
    if (key) drafts.delete(key)
    attachmentReadGeneration += 1
    set({ attachmentDraftKey: key, attachmentDrafts: drafts, attachedFiles: files })
    if (key && target && isElectronShell() && !restoredWindowDrafts.has(key) && !pendingWindowAttachmentReads.has(key)) {
      const restore = readWindowAttachmentDraft(key).then((stored) => {
        if (restoredWindowDrafts.has(key)) return
        restoredWindowDrafts.add(key)
        hydratingWindowAttachments = true
        try {
          const current = get()
          const names = new Set(current.getAttachedFiles(target).map((file) => file.filename.toLowerCase()))
          current.restoreAttachedFiles(keepFromBefore(stored.filter((file) => !names.has(file.filename.toLowerCase()))), target)
        }
        finally { hydratingWindowAttachments = false }
      }).catch(() => undefined)
      pendingWindowAttachmentReads.set(key, restore)
      void restore.finally(() => pendingWindowAttachmentReads.delete(key))
    }
  },
  restoreAttachedFiles: (files, target) => {
    const state = get()
    const key = target ? getChatDraftIdentityKey(target) : null
    const existing = key === state.attachmentDraftKey ? state.attachedFiles : (key && state.attachmentDrafts.get(key)) || []
    const present = new Set(existing.map((file) => file.id))
    const missing = files.filter((file) => !present.has(file.id))
    if (!missing.length || (!key && state.attachmentDraftKey)) return
    set((current) => appendAttachedFiles(current, missing, target))
  },
  moveAttachedFiles: (from, to) => {
    if (!from || !to) return
    const state = get()
    const fromKey = getChatDraftIdentityKey(from)
    if (fromKey === getChatDraftIdentityKey(to)) return
    const files = fromKey === state.attachmentDraftKey ? state.attachedFiles : state.attachmentDrafts.get(fromKey) ?? []
    if (!files.length) return
    state.restoreAttachedFiles(files, to)
    get().clearAttachedFiles(from)
  },
  activeEditorFile: null,

  setPendingInputText: (text, mode = "replace", target = null) =>
    set({ pendingInputText: text, pendingInputMode: mode, pendingInputTarget: text === null ? null : target }),

  consumePendingInputText: (target = null) => {
    const { pendingInputText, pendingInputMode, pendingInputTarget } = get()
    if (pendingInputText === null || pendingInputTarget !== target) return null
    set({ pendingInputText: null, pendingInputMode: "replace", pendingInputTarget: null })
    return { text: pendingInputText, mode: pendingInputMode }
  },

  requestPresetSubmit: (text, type) => set({ pendingPresetSubmit: { text, type } }),

  consumePendingPresetSubmit: () => {
    const { pendingPresetSubmit } = get()
    if (pendingPresetSubmit === null) return null
    set({ pendingPresetSubmit: null })
    return pendingPresetSubmit
  },

  requestDraftSubmit: (draftId, text) => set({ pendingDraftSubmit: { draftId, text } }),

  consumePendingDraftSubmit: (draftId) => {
    const { pendingDraftSubmit } = get()
    if (pendingDraftSubmit === null) return null
    set({ pendingDraftSubmit: null })
    return pendingDraftSubmit.draftId === draftId ? pendingDraftSubmit.text : null
  },

  requestDraftContent: (draftId, content) => set({
    pendingDraftContent: {
      draftId,
      files: content.files,
      text: content.text?.trim() || null,
      rejected: content.rejected ?? [],
      accept: content.accept,
    },
  }),

  consumePendingDraftContent: (draftId) => {
    const { pendingDraftContent } = get()
    if (pendingDraftContent === null || draftId === null) return null
    if (pendingDraftContent.draftId !== draftId) return null
    set({ pendingDraftContent: null })
    return {
      files: pendingDraftContent.files,
      text: pendingDraftContent.text,
      rejected: pendingDraftContent.rejected,
      accept: pendingDraftContent.accept,
    }
  },

  requestDraftDictation: (draftId) => set({ pendingDraftDictation: { draftId } }),

  consumePendingDraftDictation: (draftId) => {
    if (get().pendingDraftDictation?.draftId !== draftId) return false
    set({ pendingDraftDictation: null })
    return true
  },

  setPendingGuestIssue: (issue, target = null) => set({ pendingGuestIssue: issue, pendingGuestIssueTarget: issue === null ? null : target }),

  consumePendingGuestIssue: (target = null) => {
    const { pendingGuestIssue: issue, pendingGuestIssueTarget } = get()
    if (issue === null || pendingGuestIssueTarget !== target) return null
    set({ pendingGuestIssue: null, pendingGuestIssueTarget: null })
    return issue
  },

  requestBtwComposer: (request) => set({ pendingBtwComposerRequest: request }),

  consumePendingBtwComposerRequest: (parentSessionId) => {
    const request = get().pendingBtwComposerRequest
    if (!request || request.parentSessionId !== parentSessionId) return null
    set({ pendingBtwComposerRequest: null })
    return request
  },

  setPendingSyntheticParts: (parts, target = null) => {
    if (target === null) {
      set({ pendingSyntheticParts: parts })
      return
    }
    const pinned = new Map(get().pinnedSyntheticParts)
    if (parts?.length) pinned.set(target, parts)
    else pinned.delete(target)
    set({ pinnedSyntheticParts: pinned })
  },

  consumePendingSyntheticParts: (target = null, only) => {
    const parts = get().getPendingSyntheticParts(target)
    const left = only ? parts?.filter((part) => !only.includes(part)) ?? [] : []
    if (parts !== null) get().setPendingSyntheticParts(left.length > 0 ? left : null, target)
    return only ? parts?.filter((part) => only.includes(part)) ?? null : parts
  },

  getPendingSyntheticParts: (target = null) => (
    target === null ? get().pendingSyntheticParts : get().pinnedSyntheticParts.get(target) ?? null
  ),

  addAttachedFile: async (file, target, onAttached, options) => {
    const generation = attachmentReadGeneration
    const isStale = () => options?.signal?.aborted === true || (!(options?.shared && target) && generation !== attachmentReadGeneration)
    const redacted = INTAKE_REDACTED_FILENAME.test(file.name)
    const referencePath = redacted ? null : options?.nativePath ?? pathForDroppedFile(file)
    const media = /^(audio|video)\//i.test(file.type)
    const declaredVideo = getAttachmentInputModality(file.type) === "video"
    const largeText = declaredVideo && !redacted && file.size > MAX_INLINE_ATTACHMENT_BYTES
      && (referencePath || file.size <= MAX_SAVED_ATTACHMENT_BYTES) && await inspectTextContent(file).catch((error) => { if (referencePath) return null; throw preparationFailure(file.name, error) })
    const video = declaredVideo && !largeText
    const land = (files: AttachedFile[]): boolean => {
      set((state) => appendAttachedFiles(state, files, target))
      onAttached?.(files)
      return true
    }
    const attachReference = async (path: string): Promise<boolean> => {
      const reference = await prepareFileReference(file, path, video ? await probeVideoMetadata(file) : undefined)
      return isStale() ? false : land([reference])
    }
    const assertUploadSize = (source: File) => {
      if (source.size <= MAX_SAVED_ATTACHMENT_BYTES) return
      throw new Error(formatMessage(useI18nStore.getState().dictionary, 'chat.fileAttachment.toast.overSendLimit', {
        name: source.name,
        size: formatFileSize(MAX_SAVED_ATTACHMENT_BYTES),
      }))
    }
    const holdUntilSend = async (source = file): Promise<boolean> => {
      assertUploadSize(source)
      const held = await prepareBinaryAttachment(source, source.size <= MAX_INLINE_ATTACHMENT_BYTES).catch((error) => { throw preparationFailure(file.name, error) })
      return isStale() ? false : land([{ ...held, saveOnSend: true }])
    }

    if (largeText && (!referencePath || options?.saveOnSend === "reference")) return holdUntilSend(new File([file], file.name, { type: largeText }))
    if (!redacted && options?.saveOnSend === "reference") return holdUntilSend()

    if (file.size > (video && !redacted ? MAX_DIRECT_VIDEO_BYTES : MAX_INLINE_ATTACHMENT_BYTES)) {
      if (referencePath) return attachReference(referencePath)
      if (!redacted) return holdUntilSend()
      assertUploadSize(file)
      const prepared = await Promise.resolve(prepareAttachmentFile(file)).catch(() => undefined)
      if (isStale()) return false
      if (!prepared) throw preparationFailure(file.name)
      if (prepared.file.size > MAX_INLINE_ATTACHMENT_BYTES) return holdUntilSend(prepared.file)
      const attached = await prepareBinaryAttachment(prepared.file).catch((error) => { throw preparationFailure(file.name, error) })
      return isStale() ? false : land([attached])
    }

    for (let attempt = 0; attempt < MAX_ATTACHMENT_PREPARATION_ATTEMPTS; attempt += 1) {
      const reservedFilenames = attachedFilesFor(get(), target).map((attachment) => attachment.filename)
      let attachedFiles: AttachedFile[] | undefined
      try {
        attachedFiles = await prepareLocalAttachments(file, reservedFilenames)
      } catch (error) {
        if (isStale()) return false
        if (referencePath) return attachReference(referencePath)
        if (error instanceof HeicConversionError) return holdUntilSend()
        throw preparationFailure(file.name, error)
      }
      if (isStale()) return false
      if (!attachedFiles) {
        if (referencePath && !media) return attachReference(referencePath)
        if (redacted || isDocumentAttachmentFilename(file.name)) throw preparationFailure(file.name)
        if (!referencePath) return holdUntilSend()
        let binary: AttachedFile
        try {
          binary = await prepareBinaryAttachment(file)
        } catch (error) {
          if (isStale()) return false
          if (referencePath) return attachReference(referencePath)
          throw preparationFailure(file.name, error)
        }
        attachedFiles = [{ ...binary, agentPath: referencePath }]
        if (isStale()) return false
      }

      const generatedFilenames = attachedFiles.slice(1).map((attachment) => attachment.filename)
      if (hasGeneratedFilenameCollision(generatedFilenames, attachedFilesFor(get(), target))) continue

      return land(options?.saveOnSend === "copy"
        ? attachedFiles.map((attached) => ({ ...attached, saveCopyOnSend: true }))
        : attachedFiles)
    }
    return false
  },

  saveAttachmentsHeldForSend: (target, directory, sentIds, options) => {
    const key = target ? getChatDraftIdentityKey(target) : get().attachmentDraftKey
    const inFlight = heldSavesInFlight.get(key)
    if (inFlight) return inFlight
    const saving = saveHeldFiles(get, target, directory, sentIds, options)
    heldSavesInFlight.set(key, saving)
    const settle = () => { heldSavesInFlight.delete(key) }
    saving.then(settle, settle)
    return saving
  },

  removeAttachedFile: (id) =>
    set((s) => {
      const target = s.attachedFiles.find((f) => f.id === id)
      if (target?.sourceDocumentId) {
        return { attachedFiles: s.attachedFiles.filter((f) => f.sourceDocumentId !== target.sourceDocumentId) }
      }
      return { attachedFiles: s.attachedFiles.filter((f) => f.id !== id) }
    }),

  getAttachedFiles: (target) => attachedFilesFor(get(), target),
  setAttachedFiles: (files, target) => {
    const state = get()
    const key = target === undefined ? state.attachmentDraftKey : target ? getChatDraftIdentityKey(target) : null
    if (key !== state.attachmentDraftKey) {
      if (!key) return
      const drafts = new Map(state.attachmentDrafts)
      if (files.length) drafts.set(key, files)
      else drafts.delete(key)
      set({ attachmentDrafts: drafts })
      return
    }
    attachmentReadGeneration += 1
    set({ attachedFiles: files })
  },

  clearAttachedFiles: (target) => {
    const key = target === undefined ? get().attachmentDraftKey : target ? getChatDraftIdentityKey(target) : null
    if (key && isElectronShell()) {
      restoredWindowDrafts.add(key)
      windowAttachmentEdits.set(key, { clear: true, files: new Map() })
    }
    get().setAttachedFiles([], target)
  },

  addVSCodeFileAttachment: (path: string, name: string, fileSize: number | null) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const existing = get().attachedFiles.find(
      (f) => f.source === 'vscode' && f.vscodeSource === 'file' && (f.vscodePath || '') === path
    )
    const filename = existing?.filename ?? assignFileAttachmentFilenames([{ name }], get().attachedFiles.map((file) => file.filename))[0]
    const attached = vscodeFileAttachment(id, path, filename, fileSize ?? existing?.size ?? 0)
    set((s) => ({ attachedFiles: [...s.attachedFiles.filter((file) => file !== existing), attached] }))
  },

  addVSCodeSelectionAttachment: async (path: string, file: File) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const generation = attachmentReadGeneration
    const selectionKey = `${generation}\u0000${getVSCodeSelectionKey(path, file.name)}`
    const existing = get().attachedFiles.find(
      (f) => f.source === 'vscode' && f.vscodeSource === 'selection' && f.file.name === file.name && f.vscodePath === path
    )
    if (existing) {
      set((s) => ({ attachedFiles: [...s.attachedFiles.filter((f) => f.id !== existing.id), { ...existing, id }] }))
      return
    }
    if (pendingVSCodeSelectionKeys.has(selectionKey)) return
    pendingVSCodeSelectionKeys.add(selectionKey)
    let dataUrl: string
    try {
      dataUrl = await readFileAsDataUrl(file, file.type)
    } catch {
      return
    } finally {
      pendingVSCodeSelectionKeys.delete(selectionKey)
    }
    if (generation !== attachmentReadGeneration) return
    const attached: AttachedFile = {
      id,
      file,
      dataUrl,
      mimeType: file.type,
      filename: assignFileAttachmentFilenames([{ name: file.name }], get().attachedFiles.map((existing) => existing.filename))[0],
      size: file.size,
      source: 'vscode',
      vscodePath: path,
      vscodeSource: 'selection',
    }
    set((s) => ({ attachedFiles: [...s.attachedFiles, attached] }))
  },

  setActiveEditorFile: (file) => {
    if (isSameVSCodeActiveEditorFile(get().activeEditorFile, file)) return
    set({ activeEditorFile: file })
  },

  addRestoredAttachment: (file, target) => {
    set((state) => appendAttachedFiles(state, [restoredAttachedFile(file)], target))
  },
}))

export function restoredAttachedFile({ url, mimeType, filename, size, draftAttachmentId }: RestoredAttachment): AttachedFile {
  const basename = attachmentBasename(filename)
  return {
    id: `restored-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file: new File([], basename, { type: mimeType }),
    dataUrl: withRestoredPathNoteMarker(url),
    mimeType,
    filename: basename,
    agentPath: basename !== filename ? filename : undefined,
    size: attachmentByteSize(url) ?? size ?? 0,
    source: "local",
    serverPath: url,
    draftAttachmentId,
  }
}

const NO_ATTACHMENTS: AttachedFile[] = []
const restoredWindowDrafts = new Set<string>()
const pendingWindowAttachmentReads = new Map<string, Promise<void>>()
const windowAttachmentEdits = new Map<string, WindowAttachmentEdit>()
let hydratingWindowAttachments = false

const recordAttachmentChanges = (key: string, before: AttachedFile[], after: AttachedFile[]) => {
  if (before === after) return
  const oldFiles = new Map(before.map((file) => [file.id, file]))
  const changes = new Map(windowAttachmentEdits.get(key)?.files)
  for (const file of after) {
    if (oldFiles.get(file.id) !== file) changes.set(file.id, file)
    oldFiles.delete(file.id)
  }
  for (const id of oldFiles.keys()) changes.set(id, null)
  if (changes.size) windowAttachmentEdits.set(key, { clear: windowAttachmentEdits.get(key)?.clear ?? false, files: changes })
}

if ("window" in globalThis) {
  useInputStore.subscribe((state, previous) => {
    if (!isElectronShell() || hydratingWindowAttachments || state.attachmentDraftKey !== previous.attachmentDraftKey) return
    if (state.attachmentDraftKey) recordAttachmentChanges(state.attachmentDraftKey, previous.attachedFiles, state.attachedFiles)
    if (state.attachmentDrafts === previous.attachmentDrafts) return
    for (const key of new Set([...state.attachmentDrafts.keys(), ...previous.attachmentDrafts.keys()])) {
      recordAttachmentChanges(key, previous.attachmentDrafts.get(key) ?? NO_ATTACHMENTS, state.attachmentDrafts.get(key) ?? NO_ATTACHMENTS)
    }
  })
  window.addEventListener("openchamber:flush-persisted-state", (event) => {
    if (!isElectronShell() || !(event instanceof CustomEvent) || !(event.detail?.waitUntil instanceof Function)) return
    const edits = new Map(windowAttachmentEdits)
    event.detail.waitUntil(saveWindowAttachmentDrafts(edits).then(() => {
      for (const [key, edit] of edits) if (windowAttachmentEdits.get(key) === edit) windowAttachmentEdits.delete(key)
    }))
  })
}

export const useDraftAttachedFiles = (target: ChatDraftIdentity | null | undefined): AttachedFile[] => {
  const key = target === undefined ? undefined : target ? getChatDraftIdentityKey(target) : null
  return useInputStore((state) => {
    if (key === undefined || key === state.attachmentDraftKey) return state.attachedFiles
    return key ? state.attachmentDrafts.get(key) ?? NO_ATTACHMENTS : NO_ATTACHMENTS
  })
}

subscribeChatDraftDeletion((identity) => {
  useInputStore.getState().clearAttachedFiles(identity)
  void discardWindowAttachmentDraft(getChatDraftIdentityKey(identity)).catch(() => undefined)
})
