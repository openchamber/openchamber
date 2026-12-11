import { opencodeClient } from "@/lib/opencode/client"
import { selectCommandsForDirectory, useCommandsStore, type Command } from "@/stores/useCommandsStore"
import {
  selectAvailableSkillsForDirectory,
  selectSkillsCatalogCompleteForDirectory,
  useSkillsStore,
  type DiscoveredSkill,
} from "@/stores/useSkillsStore"

type GoalCommand = { name: string; template?: string }
type GoalSkill = { name: string }

type ParsedLeadingSlash = {
  name: string
  argumentsText: string
  rest: string
}

type SlashTargetMatch<TCommand extends { name: string }, TSkill extends { name: string }> =
  | { kind: "command"; command: TCommand; exact: boolean }
  | { kind: "skill"; skill: TSkill; exact: boolean }
  | { kind: "ambiguous" }
  | { kind: "none" }

export function parseLeadingSlash(content: string): ParsedLeadingSlash | null {
  if (!content.startsWith("/")) return null
  const separatorIndex = content.indexOf(" ")
  if (separatorIndex === -1) {
    const name = content.slice(1)
    return name ? { name, argumentsText: "", rest: "" } : null
  }
  const name = content.slice(1, separatorIndex)
  if (!name) return null
  return { name, argumentsText: content.slice(separatorIndex + 1), rest: content.slice(separatorIndex) }
}

function resolveSlashTarget<
  TCommand extends { name: string },
  TSkill extends { name: string },
>(
  typedName: string,
  commands: readonly TCommand[],
  skills: readonly TSkill[],
): SlashTargetMatch<TCommand, TSkill> {
  if (!typedName) return { kind: "none" }

  const exactCommand = commands.find((candidate) => candidate.name === typedName)
  if (exactCommand) return { kind: "command", command: exactCommand, exact: true }

  const exactSkill = skills.find((candidate) => candidate.name === typedName)
  if (exactSkill) return { kind: "skill", skill: exactSkill, exact: true }

  const lowered = typedName.toLowerCase()
  let matchedCommand: TCommand | null = null
  let matchedSkill: TSkill | null = null
  let matchedRegisteredName: string | null = null

  for (const candidate of commands) {
    if (candidate.name.toLowerCase() !== lowered) continue
    if (matchedRegisteredName !== null && matchedRegisteredName !== candidate.name) {
      return { kind: "ambiguous" }
    }
    matchedRegisteredName = candidate.name
    if (!matchedCommand) matchedCommand = candidate
  }

  for (const candidate of skills) {
    if (candidate.name.toLowerCase() !== lowered) continue
    if (matchedRegisteredName !== null && matchedRegisteredName !== candidate.name) {
      return { kind: "ambiguous" }
    }
    matchedRegisteredName = candidate.name
    if (!matchedSkill) matchedSkill = candidate
  }

  if (matchedCommand) return { kind: "command", command: matchedCommand, exact: false }
  if (matchedSkill) return { kind: "skill", skill: matchedSkill, exact: false }
  return { kind: "none" }
}

function expandCommandTemplate(command: GoalCommand, parsed: ParsedLeadingSlash): string {
  if (!command.template?.trim()) {
    return `/${command.name}${parsed.rest}`
  }
  const argumentsText = parsed.argumentsText
  if (command.template.includes("$ARGUMENTS")) {
    return command.template.replaceAll("$ARGUMENTS", argumentsText)
  }

  const positions = [...command.template.matchAll(/\$(\d+)/g)].map((match) => Number(match[1]))
  if (positions.length > 0) {
    const parsedArguments = [...argumentsText.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)]
      .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
    const lastPosition = Math.max(...positions)
    return command.template.replace(/\$(\d+)/g, (_match, value: string) => {
      const position = Number(value)
      return position === lastPosition
        ? parsedArguments.slice(position - 1).join(" ")
        : (parsedArguments[position - 1] ?? "")
    })
  }

  return argumentsText ? `${command.template}\n\n${argumentsText}` : command.template
}

export function expandSlashCommandGoalObjective(
  content: string,
  commands: readonly GoalCommand[],
  skills: readonly GoalSkill[] = [],
): string {
  const parsed = parseLeadingSlash(content)
  if (!parsed) return content
  const resolved = resolveSlashTarget(parsed.name, commands, skills)
  if (resolved.kind === "skill") {
    return `/${resolved.skill.name}${parsed.rest}`
  }
  if (resolved.kind !== "command") return content
  return expandCommandTemplate(resolved.command, parsed)
}

export async function resolveSlashInvocationForDirectory(
  parsed: ParsedLeadingSlash,
  directory: string | null | undefined,
): Promise<SlashTargetMatch<Command, DiscoveredSkill>> {
  const cachedCommands = selectCommandsForDirectory(useCommandsStore.getState(), directory)
  const cachedSkills = selectAvailableSkillsForDirectory(useSkillsStore.getState(), directory)
  const cached = resolveSlashTarget(parsed.name, cachedCommands, cachedSkills)

  if ((cached.kind === "command" || cached.kind === "skill") && cached.exact) {
    return cached
  }

  const [liveCommands, skillsLoaded] = await Promise.all([
    opencodeClient.listCommands(directory),
    useSkillsStore.getState().loadSkills(directory),
  ])
  const exactLiveCommand = liveCommands.find((candidate) => candidate.name === parsed.name)
  if (exactLiveCommand) {
    return { kind: "command", command: exactLiveCommand, exact: true }
  }
  if (!skillsLoaded) {
    throw new Error(`Could not load skills to resolve /${parsed.name}`)
  }
  const skillsState = useSkillsStore.getState()
  const liveSkills = selectAvailableSkillsForDirectory(skillsState, directory)
  const resolved = resolveSlashTarget(parsed.name, liveCommands, liveSkills)
  if (resolved.kind === "ambiguous" || ((resolved.kind === "command" || resolved.kind === "skill") && resolved.exact)) {
    return resolved
  }
  if (resolved.kind !== "none" && !selectSkillsCatalogCompleteForDirectory(skillsState, directory)) {
    return { kind: "none" }
  }
  return resolved
}

export async function resolveGoalObjective(
  content: string,
  directory: string | null | undefined,
): Promise<string> {
  const parsed = parseLeadingSlash(content)
  if (!parsed) return content
  const cachedCommands = selectCommandsForDirectory(useCommandsStore.getState(), directory)
  const resolved = await resolveSlashInvocationForDirectory(parsed, directory)
  if (resolved.kind === "skill") {
    return `/${resolved.skill.name}${parsed.rest}`
  }
  if (resolved.kind !== "command") return content

  let template = resolved.command.template?.trim()
    ? resolved.command.template
    : cachedCommands.find((candidate) => candidate.name === resolved.command.name)?.template
  if (!template?.trim()) {
    await useCommandsStore.getState().loadCommands(directory)
    template = selectCommandsForDirectory(useCommandsStore.getState(), directory)
      .find((candidate) => candidate.name === resolved.command.name)?.template
  }
  return expandCommandTemplate({ name: resolved.command.name, template }, parsed)
}
