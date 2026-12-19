import { BridgeRequestError, bridgeRequestErrorResponse, sendBridgeMessage } from './api/bridge';
import { jsonResponse } from './jsonResponse';

type McpBridgeRequest = { method: string; name?: string; body: unknown; directory?: string };

export const mcpBridgeResponse = async (request: McpBridgeRequest): Promise<Response> => {
  try {
    return jsonResponse(await sendBridgeMessage('api:config/mcp', request));
  } catch (error) {
    if (error instanceof BridgeRequestError && error.status !== undefined) return bridgeRequestErrorResponse(error);
    return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
};
