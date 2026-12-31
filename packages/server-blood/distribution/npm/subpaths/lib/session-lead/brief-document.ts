import { binding } from '../../native.js';
import type { briefFill as Fill } from '../../../contracts/lib/session-lead/brief-document.js';

const syntax = { heading: /^\s*#{1,6}\s/, status: /^### [a-z0-9][a-z0-9-]{0,39}$/ };
const direction = binding<(file: string, lines: RegExp, rules: typeof syntax) => string>('core.briefDirection');
export const briefDirection = (file: string) => direction(file, /\r?\n/, syntax);
export const briefFill = binding<typeof Fill>('core.briefFill');
