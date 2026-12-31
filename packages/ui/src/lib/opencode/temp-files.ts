import { z } from "zod"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { directoryHeaders } from "./directory-headers"
import { createFolderTrustFetch } from "./folder-trust-fetch"

type TempFileBytes = Uint8Array | Blob
export type TempFileSource = { filename: string; bytes: TempFileBytes | (() => Promise<TempFileBytes>) }

export type TempFileResult = { filename: string; path: string } | { filename: string; error: Error }

export type TempFileOptions = {
  isCurrentRuntime?: () => boolean
  signal?: AbortSignal
  onProgress?: (loaded: number, total: number) => void
}

type TempFileTransport = {
  directory?: string | null
  root: string
  tempDirectory: () => Promise<string>
  writeBytes: (path: string, payload: Uint8Array) => Promise<string>
  uploadError: (status: number) => Error
}

const writtenFileSchema = z.object({ data: z.object({ path: z.string().regex(/^(?:\/|[A-Za-z]:[\\/]|\\\\)/) }) })

export async function uploadTempFiles(
  files: readonly TempFileSource[],
  { signal, onProgress, isCurrentRuntime }: TempFileOptions = {},
  transport: TempFileTransport,
): Promise<TempFileResult[]> {
  const assertCurrent = () => {
    signal?.throwIfAborted()
    if (isCurrentRuntime && !isCurrentRuntime()) throw new Error("The file was not saved because the runtime changed.")
  }
  assertCurrent()
  const tmp = await transport.tempDirectory()
  const send = createFolderTrustFetch(runtimeFetch, transport.directory)
  const upload = async (path: string, body: Blob) => {
    const url = `${transport.root.replace(/\/+$/, "")}/api/experimental/fs/write?${new URLSearchParams({ path })}`
    const response = await send(url, {
      method: "POST",
      headers: { ...directoryHeaders(transport.directory), "Content-Type": "application/octet-stream" },
      body, signal, onUploadProgress: onProgress, isCurrentVisit: isCurrentRuntime,
    })
    if (!response.ok) throw transport.uploadError(response.status)
    return writtenFileSchema.parse(await response.json()).data.path
  }
  return writeTempFiles(tmp, files, assertCurrent, async (path, payload) => {
    const size = payload instanceof Blob ? payload.size : payload.byteLength
    onProgress?.(0, size)
    const saved = payload instanceof Blob ? await upload(path, payload) : await transport.writeBytes(path, payload)
    assertCurrent()
    onProgress?.(size, size)
    return saved
  }, signal)
}

export const readTempFileSource = (bytes: TempFileSource["bytes"]) =>
  bytes instanceof Uint8Array || bytes instanceof Blob ? bytes : bytes()

export async function writeTempFiles(
  root: string,
  files: readonly TempFileSource[],
  assertCurrent: () => void,
  write: (path: string, payload: TempFileBytes) => Promise<string>,
  signal?: AbortSignal,
): Promise<TempFileResult[]> {
  const folderName = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("")
  const folder = `${root.replace(/[\\/]+$/, "")}/openchamber/${folderName}`
  const results: TempFileResult[] = []
  for (const { filename, bytes } of files) {
    signal?.throwIfAborted()
    let payload: TempFileBytes
    try {
      payload = await readTempFileSource(bytes)
    } catch (error) {
      signal?.throwIfAborted()
      results.push({ filename, error: error instanceof Error ? error : new Error(String(error)) })
      continue
    }
    signal?.throwIfAborted()
    assertCurrent()
    const basename = filename.replace(/\\/g, "/").split("/").pop() || "attachment"
    const portable = basename.replace(/[<>:"|?*]/g, "_")
    const safeName = portable === "." || portable === ".." ? "attachment" : portable
    try {
      results.push({ filename, path: await write(`${folder}/${safeName}`, payload) })
    } catch (error) {
      signal?.throwIfAborted()
      results.push({ filename, error: error instanceof Error ? error : new Error(String(error)) })
    }
  }
  return results
}
