const normalize = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export interface ResolveTaskModelInput {
  sessionOverride?: unknown;
  sessionCurrentModel?: unknown;
  openChamberDefault?: unknown;
}

// Feishu task model priority:
//   1. explicit `/dd <n> models <model>` session override (in-memory only)
//   2. the session's own current model (continuing a session keeps its model)
//   3. OpenChamber's configured default model (new tasks without any model)
// Model config is never persisted in dd-bridge.json; new sessions always fall
// back to the OpenChamber default (edited in desktop settings).
// Returns '' when nothing is configured so the caller can fail visibly instead
// of letting OpenCode fall back to its own default.
export const resolveTaskModel = ({
  sessionOverride,
  sessionCurrentModel,
  openChamberDefault,
}: ResolveTaskModelInput = {}): string => normalize(sessionOverride)
  || normalize(sessionCurrentModel)
  || normalize(openChamberDefault);
