import { afterEach, beforeEach, expect, spyOn, test } from "bun:test"
import { opencodeClient } from "@/lib/opencode/client"
import { serverAttachmentSchema, toAttachedFile, toServerAttachment, withOriginalAttachment } from "@/stores/messageQueueAttachments"
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore"
import { restoredAttachedFile, useInputStore } from "./input-store"

const originalFileReader = globalThis.FileReader
const originalFetch = globalThis.fetch
beforeEach(() => {
  class DataUrlReader {
    result: string | null = null
    onload: (() => void) | null = null
    readAsDataURL(file: File) {
      void file.arrayBuffer().then((bytes) => {
        this.result = `data:${file.type};base64,${Buffer.from(bytes).toString("base64")}`
        this.onload?.()
      })
    }
  }
  Object.assign(globalThis, { FileReader: DataUrlReader })
  useInputStore.setState({ attachmentDraftKey: null, attachmentDrafts: new Map(), attachedFiles: [] })
})
afterEach(() => {
  globalThis.FileReader = originalFileReader
  globalThis.fetch = originalFetch
})

const bytes = new Uint8Array([0, 1, 2, 3])

for (const [name, type] of [["mix.wav", "audio/wav"], ["clip.mp4", "video/mp4"], ["map.zip", "application/zip"]]) {
  test(`${type} within the inline limit keeps its bytes through a synced draft and Queue then Edit`, async () => {
    const write = spyOn(opencodeClient, "writeOpenCodeTempFiles").mockResolvedValue([{ filename: name, path: `/tmp/${name}` }])
    try {
      const input = useInputStore.getState()
      expect(await input.addAttachedFile(new File([bytes], name, { type }))).toBe(true)
      const [attached] = useInputStore.getState().attachedFiles
      const dataUrl = `data:${type};base64,AAECAw==`
      expect(attached.dataUrl).toBe(dataUrl)

      let body = ""
      globalThis.fetch = Object.assign(async (_input: RequestInfo | URL, init?: RequestInit) => {
        body = String(init?.body)
        return new Response("{}")
      }, originalFetch)
      await useSessionDraftsStore.getState().save(`draft-${name}`, {
        directory: "/repo", projectId: null, text: `[${name}]`, mentions: [], attachments: [attached],
      })
      const sent = JSON.parse(body)
      expect(sent.attachmentNotes).toBeUndefined()
      const [synced] = sent.attachments
      expect(synced).toMatchObject({ filename: name, mimeType: type, dataUrl })
      expect(restoredAttachedFile({ url: synced.dataUrl, mimeType: synced.mimeType, filename: synced.filename })).toMatchObject({ mimeType: type, dataUrl })

      expect(await input.saveAttachmentsHeldForSend(null, "/repo", new Set([attached.id]), { mediaInputs: ["text"] })).toEqual([])
      const [note] = useInputStore.getState().attachedFiles
      expect(note.mimeType).toBe("text/plain")
      expect(note.agentPath).toBe(`/tmp/${name}`)
      const edited = withOriginalAttachment(toAttachedFile(serverAttachmentSchema.parse(toServerAttachment(note))))
      expect(edited).toMatchObject({ mimeType: type, dataUrl, saveOnSend: true })
      expect(new Uint8Array(await edited.file.arrayBuffer())).toEqual(bytes)
    } finally {
      write.mockRestore()
    }
  })
}

const har = (entries: unknown[]) => new File([JSON.stringify({ log: { entries } })], "capture.har", { type: "application/json" })
const secret = { name: "Authorization", value: "Bearer secret-token" }

test("a large HAR attaches its redacted text, inline when that is small and held for Send when it is not", async () => {
  const input = useInputStore.getState()
  const body = har([{ request: { headers: [secret] }, response: { content: { text: "x".repeat(11 * 1024 * 1024) } } }])
  expect(await input.addAttachedFile(body)).toBe(true)
  const [inline] = useInputStore.getState().attachedFiles
  expect(inline.saveOnSend).toBeUndefined()
  expect(inline.mimeType).toBe("text/plain")
  expect(atob(inline.dataUrl.split(",")[1])).toContain("[REDACTED]")
  expect(inline.size).toBeLessThan(1000)

  input.setAttachedFiles([])
  expect(await input.addAttachedFile(har([{ request: { headers: [secret] }, comment: "x".repeat(11 * 1024 * 1024) }]), undefined, undefined, { saveOnSend: "reference" })).toBe(true)
  const [held] = useInputStore.getState().attachedFiles
  expect(held).toMatchObject({ filename: "capture.har", dataUrl: "", saveOnSend: true })
  const text = await held.file.text()
  expect(text).toContain("[REDACTED]")
  expect(text).not.toContain("secret-token")
})

test("a large notebook is held as its readable text, and a large broken HAR is refused", async () => {
  const input = useInputStore.getState()
  const source = "x".repeat(11 * 1024 * 1024)
  const notebook = { cells: [{ cell_type: "code", source, outputs: [{ data: { "image/png": "cGl4ZWxz" } }] }] }
  expect(await input.addAttachedFile(new File([JSON.stringify(notebook)], "notes.ipynb"))).toBe(true)
  const [held] = useInputStore.getState().attachedFiles
  expect(held).toMatchObject({ dataUrl: "", saveOnSend: true })
  expect(await held.file.text()).not.toContain("cGl4ZWxz")
  await expect(input.addAttachedFile(new File([source], "broken.har"))).rejects.toThrow("Failed to attach broken.har: unreadable")
  expect(useInputStore.getState().attachedFiles).toHaveLength(1)
})

test("a TypeScript file the browser calls video still attaches as text", async () => {
  await useInputStore.getState().addAttachedFile(new File(["export const a = 1\n"], "a.ts", { type: "video/mp2t" }))
  const [attached] = useInputStore.getState().attachedFiles
  expect(attached.mimeType).toBe("text/plain")
  expect(attached.saveOnSend).toBeUndefined()
})

test("large TypeScript labeled as video stays held as text even for a video model", async () => {
  const file = new File(["x".repeat(11 * 1024 * 1024)], "large.ts", { type: "video/mp2t" })
  expect(await useInputStore.getState().addAttachedFile(file)).toBe(true)
  const [attached] = useInputStore.getState().attachedFiles
  expect([attached.mimeType, attached.saveOnSend, attached.dataUrl.length]).toEqual(["text/plain", true, 0])
})
