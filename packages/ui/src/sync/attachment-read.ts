import { formatMessage, useI18nStore } from "@/lib/i18n/store"
import { AttachmentLimitError } from "./document-archive-limits"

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

export const preparationFailure = (filename: string, cause?: unknown): Error => {
  const { dictionary } = useI18nStore.getState()
  const title = formatMessage(dictionary, "chat.chatInput.toast.attachNamedFailed", { name: filename })
  const reason = formatMessage(dictionary, cause instanceof AttachmentLimitError
    ? "chat.chatInput.toast.sharedFileTooLarge"
    : "chat.chatInput.toast.sharedFileUnreadable")
  return new Error(`${title}: ${reason}`, { cause })
}
