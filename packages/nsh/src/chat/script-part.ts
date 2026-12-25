import { Transcript as NativeTranscript } from "openchamber-native";

import type { ToolPart } from "@/lib/opencode/model";
import { soleNamedCall } from "@/lib/opencode/tools";

import { toolPart, type Row } from "./rows";

type ScriptRow = Pick<Extract<Row, { kind: "tool" }>, "partId" | "messageId" | "tool" | "status">;

export function scriptPart({ partId, messageId, tool, status }: ScriptRow, withOutput: boolean): ToolPart {
  const part = toolPart({ id: partId, messageId, tool, status, started: null, ended: null }, NativeTranscript.toolState);
  const { state } = part;
  if (state.status !== "completed" || !(withOutput || soleNamedCall(state.metadata))) return part;
  return { ...part, state: { ...state, output: NativeTranscript.copyableToolOutput(partId) ?? "" } };
}
