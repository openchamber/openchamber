import { z } from 'zod';
import { NodeError } from './errors.js';

export const machineFileKeySchema = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  y: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

type MachineFileKey = z.infer<typeof machineFileKeySchema>;

export class MachineFileSealError extends NodeError {
  readonly status: number;

  constructor(code: string, message: string, status = 409) {
    super(code, message);
    this.status = status;
  }
}

export const machineKeyChanged = (machine: string) => new MachineFileSealError(
  'machine_key_changed', `${machine} presents a different key than when it was added. Add it again if it was reinstalled.`,
);

export const sameMachineFileKey = (a: MachineFileKey, b: MachineFileKey) => a.x === b.x && a.y === b.y;
