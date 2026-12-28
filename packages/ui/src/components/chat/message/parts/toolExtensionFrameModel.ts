import {
  GUEST_TOOL_CALL_STATUSES,
  GUEST_TOOL_PAYLOAD_MAX,
  type GuestToolCall,
} from '@openchamber/sdk';
import { z } from 'zod';
import type { Metadata, ToolInput } from '@/lib/opencode/model';

export type ToolFrameCallResult =
  | { kind: 'non-terminal' }
  | { kind: 'oversize' }
  | { kind: 'ready'; callKey: string; call: GuestToolCall };

const normalizedToolCallSchema = z.object({
  callId: z.string().min(1),
  tool: z.string().min(1),
  status: z.enum(GUEST_TOOL_CALL_STATUSES),
  input: z.json().nullable(),
  output: z.string().nullable(),
  metadata: z.json().nullable(),
  error: z.string().nullable(),
});

export function buildToolFrameCall(args: {
  sessionId: string;
  messageId: string;
  partId: string;
  callId: string;
  tool: string;
  status: string;
  input: ToolInput | undefined;
  output: string | undefined;
  metadata: Metadata | undefined;
  error: string | null;
}): ToolFrameCallResult {
  if (args.status !== 'completed' && args.status !== 'error') {
    return { kind: 'non-terminal' };
  }
  const output = args.output ?? null;
  if (output !== null && output.length > GUEST_TOOL_PAYLOAD_MAX) {
    return { kind: 'oversize' };
  }
  if (args.error !== null && args.error.length > GUEST_TOOL_PAYLOAD_MAX) {
    return { kind: 'oversize' };
  }
  const candidate = {
    callId: args.callId || args.partId,
    tool: args.tool,
    status: args.status,
    input: args.input ?? null,
    output,
    metadata: args.metadata ?? null,
    error: args.error,
  };
  try {
    const serialized = JSON.stringify(candidate);
    if (serialized === undefined) return { kind: 'oversize' };
    if (new TextEncoder().encode(serialized).byteLength > GUEST_TOOL_PAYLOAD_MAX) {
      return { kind: 'oversize' };
    }
    const parsed = normalizedToolCallSchema.safeParse(JSON.parse(serialized));
    if (!parsed.success) return { kind: 'oversize' };
    return {
      kind: 'ready',
      callKey: JSON.stringify([args.sessionId, args.messageId, args.partId, args.status]),
      call: parsed.data,
    };
  } catch {
    return { kind: 'oversize' };
  }
}
