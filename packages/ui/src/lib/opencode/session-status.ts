import { z } from "zod"
import type { FormField, FormRequest } from "./model"

export const activeSessionSnapshotSchema = z.record(z.string().min(1), z.object({ type: z.literal("running") }))

const hostPermissionRequestSchema = z.object({
  id: z.string().min(1),
  sessionID: z.string().min(1),
  action: z.string(),
  resources: z.array(z.string()),
  save: z.array(z.string()).optional(),
  message: z.string().optional().catch(undefined),
})
const formOptionSchema = z.object({ value: z.string(), label: z.string(), description: z.string().optional() })
const shownField = {
  key: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  required: z.boolean().optional(),
  hidden: z.literal(false).optional(),
  when: z.array(z.never()).optional(),
}
const formFieldSchema: z.ZodType<FormField> = z.discriminatedUnion("type", [
  z.object({
    ...shownField,
    type: z.literal("string"),
    format: z.enum(["email", "uri", "date", "date-time"]).optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    pattern: z.string().optional(),
    placeholder: z.string().optional(),
    default: z.string().optional(),
    options: z.array(formOptionSchema).optional(),
    custom: z.boolean().optional(),
  }),
  z.object({
    ...shownField,
    type: z.literal("multiselect"),
    options: z.array(formOptionSchema),
    minItems: z.number().optional(),
    maxItems: z.number().optional(),
    custom: z.boolean().optional(),
    default: z.array(z.string()).optional(),
  }),
  z.object({ ...shownField, type: z.literal("boolean"), default: z.boolean().optional() }),
])
export const hookConsentMetadataSchema = z.object({
  kind: z.literal("openchamber.hook-consent"),
  tool: z.string(),
  target: z.string().optional(),
  reason: z.string().optional(),
  purpose: z.string().optional(),
  readScope: z.discriminatedUnion("kind", [
    z.object({ kind: z.enum(["pull-request", "workflow"]), target: z.string().min(1), number: z.number().int().positive() }),
    z.object({ kind: z.enum(["source", "git-status", "git-diff", "git-log"]), target: z.string().min(1) }),
  ]).optional(),
})
const formMetadataSchema: z.ZodType<NonNullable<FormRequest["metadata"]>> = z.union([
  hookConsentMetadataSchema,
  z.object({ kind: z.string() }),
])
const formAnswerableProperties = {
  fields: z.array(formFieldSchema).min(1).optional().catch(undefined),
  metadata: formMetadataSchema.optional().catch(undefined),
}
export const formAnswerableSchema = z.object(formAnswerableProperties)
const hostPageRequestSchema = z.object({
  id: z.string().min(1),
  sessionID: z.string().min(1),
  title: z.string(),
})
const hostFormRequestSchema = hostPageRequestSchema.extend(formAnswerableProperties)

export const hostSessionStatusSnapshotSchema = z.object({
  sessions: z.record(z.string().min(1), z.object({
    status: z.string(),
    lastUpdateAt: z.number(),
    turnStartedAt: z.number().optional(),
  })),
  pending: z.record(z.string().min(1), z.object({
    permissions: z.array(hostPermissionRequestSchema),
    forms: z.array(hostFormRequestSchema),
    pages: z.array(hostPageRequestSchema).optional().default([]),
  })).optional(),
  context: z.record(z.string().min(1), z.discriminatedUnion("state", [
    z.object({ state: z.literal("measured"), tokens: z.number().positive() }),
    z.object({ state: z.literal("compacted") }),
  ])).optional(),
  complete: z.boolean().optional(),
  serverTime: z.number(),
})

export type HostSessionStatusSnapshot = z.infer<typeof hostSessionStatusSnapshotSchema>
