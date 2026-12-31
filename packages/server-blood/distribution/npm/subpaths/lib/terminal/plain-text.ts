import { binding } from '../../native.js';

export const terminalPlainText = binding<(input: string) => string>('spaces.terminalText');
