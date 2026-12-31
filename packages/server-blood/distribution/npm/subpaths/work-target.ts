import { z } from 'zod';
import { OpenChamberControlError } from './lib/openchamber-control/error.js';
import { rejectAutomaticTarget } from './lib/nodes/agent-target.js';
import type { ControlInput } from './lib/openchamber-control/contracts.js';

const target = z.object({ kind: z.string() }).passthrough();
const remote = z.object({ kind: z.literal('node'), node: z.string().trim().min(1) });
function parse(value: ControlInput['target'], agent: boolean) {
  if (value == null) return null;
  const parsed = target.safeParse(value);
  if (agent) rejectAutomaticTarget(value);
  if (!parsed.success) throw new OpenChamberControlError(agent
    ? 'target is an object: { kind: "local" } or { kind: "node", node: "<machine id or name>" }'
    : 'target is an object: { kind: "local" }, { kind: "node", node: "<machine id or name>" } or { kind: "auto" }', 400);
  const { kind } = parsed.data;
  if (kind === 'local') return { kind } as const;
  if (kind === 'auto') return { kind } as const;
  if (kind !== 'node') throw new OpenChamberControlError(
    `target.kind ${JSON.stringify(kind)} is unknown: use ${agent ? 'local or node' : 'local, node or auto'}`, 400);
  const node = remote.safeParse(value);
  if (!node.success) throw new OpenChamberControlError(
    'target { kind: "node" } names the machine: { kind: "node", node: "<machine id or name>" }; machines.list lists them', 400);
  return node.data;
}
export const parseWorkTarget = (value: ControlInput['target']) => parse(value, false);
export const parseAgentWorkTarget = (value: ControlInput['target']) => parse(value, true);
