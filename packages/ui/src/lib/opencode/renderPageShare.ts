import { z } from "zod"

import { booleanish, optionalText } from "./toolInputSchemas"

const renderPageShareObjectSchema = z.object({
  recipients: z.array(z.string()).catch([]),
  summary: optionalText,
  expectAnswer: booleanish,
  message: optionalText,
  plan: z.object({ steps: z.array(z.unknown()).min(1) }).optional().catch(undefined),
})

export const renderPageShareSchema = z.union([
  renderPageShareObjectSchema,
  z.string().transform((text, context) => {
    try {
      return JSON.parse(text)
    } catch {
      context.addIssue({ code: "custom", message: "share is not JSON" })
      return z.NEVER
    }
  }).pipe(renderPageShareObjectSchema),
])

export type RenderedPageShare = { recipients: string[]; summary?: string; expectAnswer?: boolean; message?: string; plan?: { steps: unknown[] } }

export const renderedShareIsAuthored = (share: RenderedPageShare | undefined): boolean => Boolean(share?.plan || share?.message?.trim())

const besideSchema = z.object({ recipients: z.array(z.string()).min(1) }).passthrough()
const fieldsOf = (value: unknown) => {
  const parsed = besideSchema.safeParse(value)
  return parsed.success ? renderPageShareObjectSchema.parse(parsed.data) : undefined
}

export const shareBesidePage = (input: unknown): RenderedPageShare | undefined => {
  const parameters = z.object({ parameters: z.unknown() }).safeParse(input)
  return fieldsOf(parameters.success ? parameters.data.parameters : undefined) ?? fieldsOf(input)
}
