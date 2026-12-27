import { fileURLToPath } from 'node:url';

const RULE = fileURLToPath(new URL('../opencode-server/agent-compaction.mjs', import.meta.url));

export const applyAgentCompaction = (code) => {
  if (!code.includes('Effect.fn("SessionCompaction.compact")')) return undefined;
  let body = code;
  for (const [original, next] of [
    ['const settings = state.get();\n    const context = trigger.context;', 'const context = trigger.context;\n    const settings = __ocAgentCompaction(state.get(), context);'],
    ['const context = yield* load;\n    if (context.model.compaction?.type === "native")\n      return;\n    const ceiling = calculateCeiling2(context.model.limit, settings.buffer);',
      'const context = yield* load;\n    if (context.model.compaction?.type === "native")\n      return;\n    const ceiling = calculateCeiling2(context.model.limit, __ocAgentCompaction(settings, context).buffer);'],
    ['const startSummary = Effect.fnUntraced(function* (context) {\n    const settings = state.get();', 'const startSummary = Effect.fnUntraced(function* (context) {\n    const settings = __ocAgentCompaction(state.get(), context);'],
  ]) {
    if (body.split(original).length !== 2) throw new Error(`Cannot find the OpenCode compaction settings: ${original}`);
    body = body.replace(original, next);
  }
  if (body.split('state.get()').length !== 4) throw new Error('Review the readers of OpenCode compaction settings');
  return `import { agentCompaction as __ocAgentCompaction } from "openchamber:agent-compaction";\n${body}`;
};

export const agentCompactionPlugin = {
  name: 'opencode-agent-compaction',
  setup(build) {
    build.onResolve({ filter: /^openchamber:agent-compaction$/ }, () => ({ path: RULE }));
  },
};
