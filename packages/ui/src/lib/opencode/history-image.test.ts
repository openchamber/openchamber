import { expect, test } from "bun:test"
import { useConfigStore } from "@/stores/useConfigStore"
import { restoredAttachedFile } from "@/sync/input-store"
import { attachmentFilePart, filesForModel } from "@/sync/model-attachment-paths"
import { historyFilesForDraft } from "./history-image"

test("Edit and Fork preserve the exact size and direct route of a VS Code disk video", async () => {
  const previous = useConfigStore.getState().getModelMetadata
  useConfigStore.setState({ getModelMetadata: (providerId, id) => ({ providerId, id, modalities: { input: ["text", "video"] } }) })
  const model = { providerID: "google", modelID: "gemini" }
  const identity = { type: "file" as const, mime: "text/plain", filename: "my clip.mp4", sessionID: "ses_1", messageID: "msg_1" }
  const url = "file:///repo/my%20clip.mp4"
  try {
    const sent = await filesForModel(model, [{ ...identity, url, size: 15_344_217 }], "/repo", () => true)
    const history = sent.map((file, index) => ({
      ...identity, id: `prt_${index}`, url: file.url.replace(";x-openchamber=path-note", ""),
    }))
    const restored = (await historyFilesForDraft(history)).map(restoredAttachedFile)
    expect(restored[0].size).toBe(15_344_217)
    expect(restored).toHaveLength(1)
    const resent = await filesForModel(model, restored.map(attachmentFilePart), "/repo", () => true)
    expect(resent).toHaveLength(2)
    expect(resent[0].url).toBe(url)
    const unrelated = await historyFilesForDraft([{ ...history[0], url: "file:///other/my%20clip.mp4" }, history[1]])
    expect(restoredAttachedFile(unrelated[0]).size).toBe(0)
    expect(unrelated).toHaveLength(2)
  } finally {
    useConfigStore.setState({ getModelMetadata: previous })
  }
})
