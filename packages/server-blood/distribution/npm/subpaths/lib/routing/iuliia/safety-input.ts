import { z } from 'zod';
import { binding } from '../../../native.js';
import { isString } from '../../shared/object-guards.js';
import type * as API from '../../../../contracts/lib/routing/iuliia/safety-input.js';
export type { ToolExamples, ToolGlossary } from '../../../../contracts/lib/routing/iuliia/safety-input.js';

export const toolGlossarySchema: typeof API.toolGlossarySchema = z.record(z.string(), z.string());
export const toolExamplesSchema: typeof API.toolExamplesSchema = z.record(z.string(), z.array(z.tuple([z.string(), z.array(z.string())])));
export const toolNotes = binding<typeof API.toolNotes>('safety.notes');
const render = binding<(action: Parameters<typeof API.renderSafetyInput>[0], notes: string[]) => string>('safety.render');
export const renderSafetyInput: typeof API.renderSafetyInput = (action, glossary, examples) => {
  const { command } = action.metadata;
  const annotate = action.type === 'bash' && isString(command) && command.length < 20000;
  return render(action, annotate ? toolNotes(command, glossary, examples) : []);
};
