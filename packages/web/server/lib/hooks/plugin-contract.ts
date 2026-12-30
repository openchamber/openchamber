import type { JsonObject } from '../shared/json-values.js';
import { HOOKS_RUN_BUDGET_MS } from './events.js';

export const HOOKS_PLUGIN_ID = 'openchamber-hooks';
export const HOOKS_EVENT_ROUTE = '/api/openchamber/hooks/event';
export const HOOKS_CALLBACK_TIMEOUT_MS = HOOKS_RUN_BUDGET_MS + 60_000;
export const HOOK_NOTICE_LIMIT_BYTES = 8192;
export const STOP_BLOCK_WARNING = 'Stop cannot block the turn. Use a waiting form for questions.';
export const SENSITIVE_HOOK_TEXT = /(?:bearer\s|:\/\/[^/\s"]+@|(?:password|token|secret(?:[_-]?key)?|authorization|--auth|access[_-]?key(?:[_-]?id)?|api[_-]?key|private[_-]?key|cookie)["'\s:=]|auth["']?\s*[:=]|gh[pousr]_|github_pat_|sk-[a-z0-9]{16})/i;

export const SHELL_TARGET_OVERRIDE = /^(?:GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|EXTERNAL_DIFF|EXEC_PATH|CONFIG(?:_.*)?)|GH_(?:HOST|REPO|CONFIG_DIR)|BASH_ENV|ENV|ZDOTDIR)$/i;
export const SHELL_LOCATION_VARIABLES = ['PATH', 'HOME', 'SHELL'];

export function isHookNoticeMessage(message: { metadata?: JsonObject }) {
  const metadata = message?.metadata;
  return metadata?.source === 'openchamber-hooks' && (metadata.hook_event !== 'SessionStart' || 'hookNotice' in metadata);
}
