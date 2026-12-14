import { host } from "nsh";

/**
 * Diagnostic tracing for the test build's look runs: on only when the look opens the app with the
 * host parameter `trace` naming the area (`trace=sidebar`). Each line is `[trace] <tag> <json>`,
 * cut to 4000 characters, in the test runner's log.
 */
const areas = new Set(String(host.params.trace ?? "").split(",").filter(Boolean));

export const tracing = (area: string): boolean => areas.has(area);

export function trace(area: string, tag: string, data: unknown): void {
  if (!areas.has(area)) return;
  let text: string;
  try {
    text = JSON.stringify(data, (_key, value) => (value instanceof Map ? Object.fromEntries(value) : value instanceof Set ? [...value] : value));
  } catch (error) {
    text = `unserializable: ${String(error)}`;
  }
  console.log(`[trace] ${tag} ${text.slice(0, 4000)}`);
}
