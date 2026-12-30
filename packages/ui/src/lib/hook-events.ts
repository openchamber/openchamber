export const HOOK_EVENT_NAMES = [
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PermissionRequest',
  'PreCompact',
  'SessionStart',
  'SubagentStart',
  'Interrupt',
  'SessionEnd',
  'Stop',
  'ModelRequest',
  'ModelResolve',
] as const;

export type HookEventName = (typeof HOOK_EVENT_NAMES)[number];
