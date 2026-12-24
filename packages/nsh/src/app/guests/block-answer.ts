import { HostRequestError } from "@openchamber/sdk";

import type { PluginPaneProps } from "../../ui/plugin-pane";

export function answerGuestBlock(block: PluginPaneProps["block"], clicked: boolean | undefined, text: string): Promise<void> {
  if (!block) return Promise.reject(new Error("Only a block in the chat can answer the agent."));
  if (clicked === undefined) return Promise.reject(new HostRequestError("UNSUPPORTED", "This app cannot answer a block from an extension's page yet."));
  return clicked ? block.answer(text) : Promise.reject(new Error("answerBlock works only from a click."));
}
