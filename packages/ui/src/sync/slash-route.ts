import type { SlashRoute } from "./send-message-options"
import { parseLeadingSlash, resolveSlashInvocationForDirectory } from "./slash-invocation"

export async function resolveSlashRoute(content: string, directory: string | undefined): Promise<SlashRoute> {
  const parsed = parseLeadingSlash(content)
  if (!parsed) return { kind: "prompt" }
  const resolved = await resolveSlashInvocationForDirectory(parsed, directory)
  if (resolved.kind === "command") return { kind: "command", name: resolved.command.name }
  return resolved.kind === "skill" ? { kind: "skill", name: resolved.skill.name } : { kind: "prompt" }
}
