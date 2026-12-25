import { z } from "zod"

import type { JsonValue, Metadata, ToolState, ToolStateCompleted } from "./model"
import { renderPageShareSchema, renderedShareIsAuthored, shareBesidePage, type RenderedPageShare } from "./renderPageShare"
import type { ToolName } from "./tool-name"
import { booleanish, optionalText } from "./toolInputSchemas"

export const OPENCHAMBER_RENDER_TOOL = "openchamber_render"

const renderPageFields = z.object({
  html: z.string().optional().catch(undefined),
  ui: z.string().optional().catch(undefined),
  title: optionalText,
  awaitAnswer: booleanish,
  answerLater: booleanish,
  share: renderPageShareSchema.optional().catch(undefined),
})

const renderPageInputSchema = renderPageFields
  .extend({ parameters: renderPageFields.optional().catch(undefined) })
  .catch({})

const jsonObject = z.record(z.string(), z.json())

const spilledCallSchema = z
  .object({ action: z.string() })
  .transform(({ action }): z.infer<typeof renderPageFields> => {
    let revived: unknown
    try {
      revived = JSON.parse(action)
    } catch {
      return {}
    }
    const spilled = jsonObject.safeParse(revived)
    if (!spilled.success) return {}
    const { parameters, ...siblings } = spilled.data
    const nested = jsonObject.safeParse(parameters)
    return renderPageFields.parse({ ...siblings, ...nested.data })
  })
  .catch({})

export const spilledCallFields = (input: JsonValue | undefined): z.infer<typeof renderPageFields> => (
  spilledCallSchema.parse(input ?? {})
)

const pageAnswerSchema = z.union([
  z.object({ answered: z.literal(true), summary: z.string(), data: z.json().catch(null) }),
  z.object({ answered: z.literal(false), reason: z.string().optional().catch(undefined) }),
])

const openChamberResultSchema = z
  .object({
    openchamber: z.object({
      ok: z.boolean().optional().catch(undefined),
      answer: pageAnswerSchema.optional().catch(undefined),
    }).optional().catch(undefined),
  })
  .catch({})

const jsonTextSchema = z.string().transform((text, context) => {
  try {
    return z.json().parse(JSON.parse(text))
  } catch {
    context.addIssue({ code: "custom", message: "not JSON" })
    return z.NEVER
  }
})

const hostedResultEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(1),
    action: z.literal("render.page"),
    ok: z.boolean(),
    data: z.object({
      answer: pageAnswerSchema.optional().catch(undefined),
    }).optional().catch(undefined),
  })
  .catch({ schemaVersion: 1 as const, action: "render.page" as const, ok: false })

const hasExplicitOpenChamberResult = (metadata: Metadata | undefined): boolean => (
  metadata !== null
  && typeof metadata === "object"
  && Object.prototype.hasOwnProperty.call(metadata, "openchamber")
)

const completedRenderResult = (state: ToolStateCompleted) => {
  if (hasExplicitOpenChamberResult(state.metadata)) {
    return openChamberResultSchema.parse(state.metadata).openchamber ?? { ok: false }
  }
  const text = state.output?.trim()
  if (!text) return undefined
  const outer = jsonTextSchema.safeParse(text)
  if (!outer.success) return undefined
  const inner = jsonTextSchema.safeParse(outer.data)
  const envelope = hostedResultEnvelopeSchema.parse(inner.success ? inner.data : outer.data)
  const answer = envelope.data?.answer
  return { ok: envelope.ok, ...(answer === undefined ? {} : { answer }) }
}

const acceptedCallSchema = z
  .object({ openchamber_render: z.object({ accepted: z.boolean().optional().catch(undefined) }).optional().catch(undefined) })
  .catch({})

const isRenderTool = (toolName: ToolName): boolean => toolName === OPENCHAMBER_RENDER_TOOL

export type RenderedPageAsk =
  | { kind: "show" }
  | { kind: "drawing" }
  | { kind: "waiting"; later?: true }
  | { kind: "answered"; summary: string; data: JsonValue; undelivered?: true }
  | { kind: "answered-in-chat" }
  | { kind: "chat-sent-earlier" }
  | { kind: "not-drawn"; undelivered?: true }
  | { kind: "declined"; undelivered?: true }
  | { kind: "unanswered" }
  | { kind: "later" }

const TITLE_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", "#39": "'", apos: "'", nbsp: " " } as const
const RENDER_PAGE_MAX_TITLE_LENGTH = 120
const elementText = (html: string, pattern: RegExp): string => (pattern.exec(html)?.[1] ?? "")
  .replace(/<[^>]*>/g, " ")
  .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, entity: keyof typeof TITLE_ENTITIES) => TITLE_ENTITIES[entity])
  .replace(/\s+/g, " ")
  .trim()
const pageTitleFromHtml = (html: string): string => (
  elementText(html, /<title\b[^>]*>([\s\S]*?)<\/title>/i)
  || elementText(html, /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i)
).slice(0, RENDER_PAGE_MAX_TITLE_LENGTH).trim()

export function renderedPage(
  toolName: ToolName,
  state: ToolState,
): { html: string; ui?: string; title: string; ask: RenderedPageAsk; share?: RenderedPageShare } | null {
  if (!isRenderTool(toolName)) return null
  const parsed = renderPageInputSchema.parse(state.input ?? {})
  const spilled = spilledCallFields(state.input)
  const html = parsed.parameters?.html ?? parsed.html ?? spilled.html ?? ""
  const ui = parsed.parameters?.ui ?? parsed.ui ?? spilled.ui
  const share = parsed.parameters?.share ?? parsed.share ?? spilled.share ?? shareBesidePage(state.input)
  const page = ui?.trim() ? { html: "", ui } : html.trim() ? { html } : renderedShareIsAuthored(share) ? { html: "" } : null
  if (!page) return null
  const title = (parsed.parameters?.title ?? parsed.title ?? spilled.title)?.trim() || pageTitleFromHtml(html)
  if (share) {
    if (state.status !== "completed") return null
    const result = completedRenderResult(state)
    return result?.ok === true ? { ...page, title, ask: { kind: "show" }, share } : null
  }
  if ((parsed.parameters?.awaitAnswer ?? parsed.awaitAnswer ?? spilled.awaitAnswer) === true) {
    if (state.status === "running") return { ...page, title, ask: { kind: "waiting" } }
    if (state.status === "error") return { ...page, title, ask: { kind: "unanswered" } }
  }
  if (state.status === "running" && acceptedCallSchema.parse(state.metadata ?? {}).openchamber_render?.accepted === true) {
    return { ...page, title, ask: { kind: "drawing" } }
  }
  if (state.status !== "completed") return null
  const result = completedRenderResult(state)
  if (result?.ok !== true) return null
  const answer = result.answer
  if ((parsed.parameters?.answerLater ?? parsed.answerLater ?? spilled.answerLater) === true && !answer) return { ...page, title, ask: { kind: "later" } }
  if (answer?.answered === true) return { ...page, title, ask: { kind: "answered", summary: answer.summary, data: answer.data } }
  if (answer?.answered === false) {
    const kind = answer.reason === "chat-sent-earlier" ? "chat-sent-earlier"
      : answer.reason === "ui-not-drawn" ? "not-drawn"
        : answer.reason === "declined" ? "declined"
          : "answered-in-chat"
    return { ...page, title, ask: { kind } }
  }
  return { ...page, title, ask: { kind: "show" } }
}
