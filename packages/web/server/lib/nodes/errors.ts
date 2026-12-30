import { z } from 'zod';

export const BUN_OUTDATED = 'bun_outdated';

export class NodeError extends Error {
  readonly code: string;
  readonly details: Record<string, string | number | null>;

  constructor(code: string, message: string, details: Record<string, string | number | null> = {}) {
    super(message);
    this.name = 'NodeError';
    this.code = code;
    this.details = details;
  }
}

export const failureMessage = <Failure,>(error: Failure) => (error instanceof Error ? error.message : String(error));

const codedError = z.object({ code: z.string() });

export const failureCode = <Failure,>(error: Failure): string | null => {
  if (error instanceof NodeError) return error.code;
  const coded = codedError.safeParse(error);
  return coded.success ? coded.data.code : null;
};

const ERROR_TEXT_CHARACTERS = 300;

export const shortText = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, ERROR_TEXT_CHARACTERS);

const ROUTE_REFUSALS = new Set(['node_refused', 'server_mismatch', 'https_required', 'relay_not_allowed']);
export const isRouteRefusal = (code: string | null) => code !== null && ROUTE_REFUSALS.has(code);
