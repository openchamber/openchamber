export type ConfigChangeScope = "agents" | "providers" | "commands" | "skills" | "all";

export interface ConfigChangeEvent {
  scope: Exclude<ConfigChangeScope, "all">;
  source?: string;
}

type ConfigChangeListener = (event: ConfigChangeEvent) => void | Promise<void>;

const listeners = new Set<ConfigChangeListener>();

export function subscribeToConfigChanges(
  listener: ConfigChangeListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitConfigChange(
  scope: Exclude<ConfigChangeScope, "all">,
  options?: { source?: string },
): void {
  const event: ConfigChangeEvent = { scope, source: options?.source };

  for (const listener of listeners) {
    try {
      const result = listener(event);
      if (result instanceof Promise) {
        result.catch((error) => {
          console.error("[ConfigSync] Async listener failed:", error);
        });
      }
    } catch (error) {
      console.error("[ConfigSync] Listener threw:", error);
    }
  }
}

export function scopeMatches(
  event: ConfigChangeEvent,
  scope: Exclude<ConfigChangeScope, "all">,
): boolean {
  return event.scope === scope;
}
