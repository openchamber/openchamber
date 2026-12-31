import { binding } from '../../native.js';
import type { DeltaVisibility } from '../../../contracts/lib/event-stream/delta-visibility.js';
import type { JsonValue } from './contracts.js';

const patterns = {
  event: /^session\.(text|reasoning|tool\.input)\.(started|delta|ended)$/,
  fence: /^ {0,3}(`{3,}|~{3,})/,
  block: /^(?:\s*(?:[-*+]|\d+[.)])\s| {0,3}#{1,6}\s)/,
  title: /^ {0,3}(?:#{1,6}\s|(?:\*\*|__)[^*_].*(?:\*\*|__):?\s*$)/,
  path: /"(?:path|filePath|file_path)"\s*:\s*"(?:[^"\\]|\\.)*"/,
  separator: '\0',
};
const visibility = binding<(parts: Map<string, unknown>, payload: JsonValue, syntax: typeof patterns) => DeltaVisibility>('core.visibility');
export function createDeltaVisibility() {
  const parts = new Map<string, unknown>();
  return (payload: JsonValue) => visibility(parts, payload, patterns);
}
