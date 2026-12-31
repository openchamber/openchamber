import { binding } from '../../native.js';

export const scriptDiagnostic = binding<(message: string, source: string, offset: number) => string>('spaces.diagnostic');
export const locatedError = binding<(message: string, source: string, originalStart: number, prefix: string) => string>(
  'spaces.located',
);
