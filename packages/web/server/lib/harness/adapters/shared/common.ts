import os from 'node:os';
import {
  HarnessError,
  type HarnessAdapterEvent,
  type HarnessDiagnostic,
  type HarnessDiagnosticContext,
  type HarnessPromptContent,
  type HarnessThinkingOption,
} from '../../contracts.js';
import type { JsonValue } from '../../../shared/json-values.js';
import { parseJsonRecord } from '../../../shared/external-json.js';
import { resolveHarnessExecutable, spawnHarnessProcess } from '../../process/spawn.js';

export interface CommandSpec {
  binary: string;
  baseArgs: string[];
}

export interface PlainJsonRecord {
  [key: string]: JsonValue;
}

export interface ParsedPromptContent {
  text: string;
  images: Array<{ type: 'image'; data: string; mimeType: string }>;
}

export interface ParsedProviderModelId {
  provider: string;
  modelId: string;
}

export const resolveCommandSpec = (command: string[] | undefined, fallback: readonly string[]): CommandSpec => {
  const selected = command && command.length > 0 ? command : [...fallback];
  return {
    binary: selected[0] ?? fallback[0] ?? '',
    baseArgs: selected.slice(1),
  };
};

export const errorEventPayload = (error: Error, stderr?: string) => {
  const payload: HarnessErrorEventPayload = { code: 'HARNESS_OPERATION_FAILED', message: error.message };
  if (stderr && stderr.trim().length > 0) payload.diagnostic = stderr.trim();
  return payload;
};

export type HarnessErrorEventPayload = HarnessAdapterEvent extends infer Event
  ? Event extends { type: 'process.exit'; error: infer ErrorPayload }
    ? ErrorPayload
    : never
  : never;

export const parsePromptContent = (content: readonly HarnessPromptContent[]): ParsedPromptContent => {
  const texts: string[] = [];
  const images: Array<{ type: 'image'; data: string; mimeType: string }> = [];
  for (const block of content) {
    if (block.type === 'text' && block.text !== undefined) {
      texts.push(block.text);
      continue;
    }
    if ((block.type === 'image' || block.type === 'attachment') && block.data && block.mimeType && block.mimeType.startsWith('image/')) {
      images.push({ type: 'image', data: block.data, mimeType: block.mimeType });
      continue;
    }
    throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', `This harness does not support prompt content type ${block.type}`);
  }
  const text = texts.join('\n');
  if (!text.trim() && images.length === 0) {
    throw new HarnessError(400, 'INVALID_INPUT', 'Prompt content is empty');
  }
  return { text, images };
};

export const THINKING_LABELS = new Map<string, string>([
  ['off', 'Off'],
  ['none', 'None'],
  ['minimal', 'Minimal'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'XHigh'],
  ['max', 'Max'],
  ['ultra', 'Ultra'],
]);

export const toThinkingOptions = (levels: readonly string[], defaultLevel?: string | null): HarnessThinkingOption[] => levels.map((level) => {
  const option: HarnessThinkingOption = {
    id: level,
    label: THINKING_LABELS.get(level) ?? level.charAt(0).toUpperCase() + level.slice(1),
  };
  if (defaultLevel && level === defaultLevel) option.isDefault = true;
  return option;
});

export const splitProviderModelId = (value: string): ParsedProviderModelId | null => {
  const slash = value.indexOf('/');
  if (slash <= 0 || slash === value.length - 1) return null;
  return { provider: value.slice(0, slash), modelId: value.slice(slash + 1) };
};

export const probeHarnessVersion = async (input: {
  binary: string;
  baseArgs: readonly string[];
  versionArgs?: readonly string[];
  env?: Record<string, string> | undefined;
  directory?: string | undefined;
  rows: Array<{ label: string; value: string }>;
  context: HarnessDiagnosticContext;
}): Promise<HarnessDiagnostic> => {
  const resolved = resolveHarnessExecutable(input.binary, { pathValue: input.env?.PATH });
  input.rows.push({ label: 'Resolved path', value: resolved ?? 'not found' });
  let version: string | undefined;
  let exitCode: number | null | undefined;
  let exitSignal: string | null | undefined;
  let stderrTail: string | undefined;
  if (resolved) {
    try {
      const child = spawnHarnessProcess({
        command: resolved,
        args: [...input.baseArgs, ...(input.versionArgs ?? ['--version'])],
        cwd: input.directory ?? os.homedir(),
        env: input.env,
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });
      const code = await new Promise<number | null>((resolve) => {
        child.once('error', () => resolve(null));
        child.once('close', (closeCode) => resolve(closeCode));
      });
      exitCode = code;
      exitSignal = null;
      stderrTail = stderr.trim().slice(-8192) || undefined;
      version = stdout.trim().split('\n')[0]?.trim() || undefined;
      if (version) input.rows.push({ label: 'Version', value: version });
      if (stderrTail) input.rows.push({ label: 'Probe stderr', value: stderrTail });
    } catch (error) {
      stderrTail = error instanceof Error ? error.message : String(error);
      input.rows.push({ label: 'Probe error', value: stderrTail });
    }
  }
  return {
    harnessId: input.context.harnessId,
    resolvedCommand: input.binary,
    resolvedPath: resolved ?? undefined,
    version,
    exitCode,
    exitSignal,
    stderrTail,
    rows: input.rows,
    diagnostic: input.rows.map((row) => `${row.label}: ${row.value}`).join('\n'),
  };
};

export const toPlainRecord = (value: JsonValue | undefined): PlainJsonRecord => {
  const record = parseJsonRecord(value);
  const result: PlainJsonRecord = {};
  if (!record) return result;
  for (const [key, entry] of Object.entries(record)) {
    if (entry !== undefined) result[key] = entry;
  }
  return result;
};
