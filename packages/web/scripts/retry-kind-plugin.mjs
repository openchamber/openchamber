import fs from 'node:fs';
import { applyAgentCompaction } from './agent-compaction-plugin.mjs';

const PREPARE = 'Effect.fn("SessionModelRequest.prepare")(function* (kind, input, shape) {';
export const RETRY_HOOK = 'retry: (event) => hooks.trigger("session", "retry", event).pipe(Effect.asVoid)';

export const addRetryKind = (code) => {
  if (!code.includes(PREPARE)) return undefined;
  if (code.split(RETRY_HOOK).length !== 2) throw new Error('Cannot find the OpenCode session retry hook');
  return code.replace(RETRY_HOOK, 'retry: (event) => hooks.trigger("session", "retry", Object.assign(event, { kind })).pipe(Effect.asVoid)');
};

const COMPACTION = 'Effect.fn("SessionCompaction.compact")';
export const SUMMARY_CONTEXT = 'context: model === context.model ? context : { ...context, model }';
export const SUMMARY_HOOK = 'hook: prepared.retry';

export const addSessionModel = (code) => {
  if (!code.includes(COMPACTION)) return undefined;
  for (const anchor of [SUMMARY_CONTEXT, SUMMARY_HOOK]) {
    if (code.split(anchor).length !== 2) throw new Error(`Cannot find the OpenCode compaction model: ${anchor}`);
  }
  return code
    .replace(SUMMARY_CONTEXT, 'context: model === context.model ? context : { ...context, model, sessionModel: context.model.ref }')
    .replace(SUMMARY_HOOK, 'hook: (event) => prepared.retry(Object.assign(event, { sessionModel: context.sessionModel ?? context.model.ref }))');
};

export const retryKindPlugin = (rewritten) => ({
  name: 'opencode-retry-kind',
  setup(build) {
    build.onLoad({ filter: /[/\\]@opencode[/\\]core[/\\]dist[/\\]chunks[/\\][^/\\]+\.js$/ }, async ({ path }) => {
      const code = await fs.promises.readFile(path, 'utf8');
      const summary = addSessionModel(code);
      const contents = addRetryKind(code) ?? (summary && applyAgentCompaction(summary));
      if (contents === undefined) return undefined;
      rewritten.add(path);
      return { loader: 'js', contents };
    });
  },
});
