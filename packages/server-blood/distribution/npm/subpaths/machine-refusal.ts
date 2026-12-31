import { IntakeError } from './machine-intake.js';

export type Refusal = [code: string, message: string, status: number];
export function accept(refusal: Refusal | null) {
  if (refusal) throw new IntakeError(...refusal);
}
