import { binding } from '../../native.js';
import { languageName } from './languages.js';
import type { buildPrompt as Build } from '../../../contracts/lib/walkthrough/prompt.js';

const compose = binding<(input: Parameters<typeof Build>[0], name: typeof languageName) => ReturnType<typeof Build>>('walkthrough.prompt');
export const JSON_RESPONSE_INSTRUCTION = binding<() => string>('walkthrough.instruction')();
export const buildPrompt: typeof Build = input => compose(input, languageName);
