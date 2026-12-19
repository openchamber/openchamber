import { buildCommandVariables, canRunCommand, findMagicPromptCommand, parseSlashCommand, type MagicPromptCommand } from "@/components/chat/composer/submit/slashCommands";
import { loadMagicPrompts } from "@/lib/magicPrompts";

type PromptCommand = { command: MagicPromptCommand; argument: string };
type RenderedPrompt = { text: string; instructions: { text: string }[] };

export function promptCommandOf(text: string, hasSession: boolean): PromptCommand | null {
  const parsed = parseSlashCommand(text);
  const command = parsed ? findMagicPromptCommand(parsed.name) : null;
  if (!parsed || !command || !canRunCommand(command, { hasSession, hasDraft: !hasSession })) return null;
  return { command, argument: parsed.argument };
}

export async function renderPromptCommand({ command, argument }: PromptCommand, directory: string | null, sessionId: string | null): Promise<RenderedPrompt> {
  const variables = buildCommandVariables(command, argument, sessionId);
  const prompts = await loadMagicPrompts(directory);
  return {
    text: prompts.render(command.visiblePrompt, variables.visible),
    instructions: [{ text: prompts.render(command.instructionsPrompt, variables.instructions) }],
  };
}

export async function readPrompt(text: string, directory: string | null, sessionId: string | null): Promise<RenderedPrompt> {
  const command = promptCommandOf(text, true);
  return command ? renderPromptCommand(command, directory, sessionId) : { text, instructions: [] };
}
