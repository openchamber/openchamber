import { binding } from './native.js';
import type * as Wait from '../contracts/lib/agent-tool/answer-wait-plugin.js';
import type * as Interim from '../contracts/lib/agent-tool/interim-note.js';
import type * as Guidance from '../contracts/lib/agent-tool/knowledge-guidance.js';
import type * as Render from '../contracts/lib/agent-tool/render-tool.js';
import type * as Lead from '../contracts/lib/session-lead/agent-tool-plugin.js';
import type * as Bridge from '../contracts/lib/opencode/external-plugin-connection.js';

type Exports = typeof Wait & typeof Interim & typeof Guidance & typeof Render & typeof Lead & typeof Bridge;
type TextKey = { [K in keyof Exports]: Exports[K] extends string ? K : never }[keyof Exports];
export const pluginText = binding<{
  <K extends TextKey>(key: K): Exports[K];
  (key: 'answerWaitSetup' | 'answerClosedInChat' | 'answerConnectionLost', value: string): string;
  (key: 'shareFoldBlock', fields: readonly string[] | null): string;
}>('core.pluginText');
