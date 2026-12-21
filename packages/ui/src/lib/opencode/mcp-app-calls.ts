import { normalizeOpencodeError, opencodeClient } from "./client"
import type { JsonValue, McpAppCallResult, McpAppResource } from "./model"

type McpAppTarget = { directory: string; sessionID: string; server: string }

const sdkFor = (directory: string) => opencodeClient.getScopedSdkClient(directory)

const rethrow = (operation: string) => (error: Error): never => {
  throw normalizeOpencodeError(operation, error)
}

export async function readExperimentalFlags(directory: string): Promise<Record<string, boolean>> {
  return sdkFor(directory).experimental.flag.get().then((response) => response.data, rethrow("experimental.flag.get"))
}

export async function readMcpAppResource(target: McpAppTarget & { uri: string }, signal?: AbortSignal): Promise<McpAppResource> {
  return sdkFor(target.directory).experimental.mcp.app
    .resource({ server: target.server, sessionID: target.sessionID, uri: target.uri }, { signal })
    .then((response) => response.data, rethrow("mcp.app.resource"))
}

export async function callMcpAppTool(
  target: McpAppTarget & { name: string; arguments: Record<string, JsonValue> },
  signal?: AbortSignal,
): Promise<McpAppCallResult> {
  return sdkFor(target.directory).experimental.mcp.app
    .call({ server: target.server, sessionID: target.sessionID, name: target.name, arguments: target.arguments }, { signal })
    .then((response) => response.data, rethrow("mcp.app.call"))
}
