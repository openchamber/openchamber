import { z } from "zod"
import type { JsonValue, ToolInput, ToolPart } from "./model"
import { isExecuteTool } from "./tools"

const jsonRecord = z.record(z.string(), z.json())

const callSchema = z.object({
  server: z.string().min(1),
  resourceUri: z.string().startsWith("ui://"),
  content: z.array(jsonRecord.nullable().catch(null)).catch([]).transform((blocks) => blocks.filter((block) => block !== null)),
  structuredContent: z.json().optional().catch(undefined),
  meta: jsonRecord.optional().catch(undefined),
})

const scriptRowSchema = z.object({
  tool: z.string().optional().catch(undefined),
  status: z.literal("completed"),
  input: jsonRecord.optional().catch(undefined),
  metadata: z.object({ mcpApp: callSchema }),
})

const scriptRowsSchema = z.object({ toolCalls: z.array(z.json()).catch([]) }).catch({ toolCalls: [] })

export type McpAppToolResult = {
  content: Array<Record<string, JsonValue>>
  structuredContent?: JsonValue
  _meta?: Record<string, JsonValue>
}

export type McpAppView = {
  key: number
  server: string
  resourceUri: string
  tool?: string
  input: ToolInput
  result: McpAppToolResult
}

const viewOf = (key: number, call: z.infer<typeof callSchema>, input: ToolInput, tool: string | undefined): McpAppView => {
  const result: McpAppToolResult = { content: call.content }
  if (call.structuredContent !== undefined) result.structuredContent = call.structuredContent
  if (call.meta !== undefined) result._meta = call.meta
  const view: McpAppView = { key, server: call.server, resourceUri: call.resourceUri, input, result }
  if (tool) view.tool = tool
  return view
}

const scriptViews = (metadata: Record<string, JsonValue>): McpAppView[] => {
  const views: McpAppView[] = []
  scriptRowsSchema.parse(metadata).toolCalls.forEach((row, index) => {
    const parsed = scriptRowSchema.safeParse(row)
    if (parsed.success) views.push(viewOf(index, parsed.data.metadata.mcpApp, parsed.data.input ?? {}, parsed.data.tool))
  })
  return views
}

const ownView = (part: ToolPart, metadata: Record<string, JsonValue>): McpAppView[] => {
  if (metadata.mcpApp === undefined || part.state.status !== "completed") return []
  const parsed = callSchema.safeParse(metadata.mcpApp)
  return parsed.success ? [viewOf(0, parsed.data, part.state.input, part.tool)] : []
}

const viewsByState = new WeakMap<ToolPart["state"], McpAppView[]>()

export function mcpAppViews(part: ToolPart): McpAppView[] {
  const known = viewsByState.get(part.state)
  if (known) return known
  const metadata = part.state.status === "pending" ? undefined : part.state.metadata
  const scripted = isExecuteTool(part.tool)
  let views: McpAppView[] = []
  if (metadata) views = scripted ? scriptViews(metadata) : ownView(part, metadata)
  viewsByState.set(part.state, views)
  return views
}

export const hasMcpAppViews = (part: ToolPart): boolean => mcpAppViews(part).length > 0
