import { MODEL_REQUEST_HOOKS } from './model-request-hooks.js';
import { FREE_ZEN_MODEL_HELPER } from './session-title-plugin.js';

const PLUGIN_ID = 'openchamber-shell-description';

const PLUGIN_PACKAGE_JSON = `${JSON.stringify({
  name: PLUGIN_ID,
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: { '.': './index.js' },
}, null, 2)}\n`;

const INPUT_DESCRIPTION = 'Explain what you will do and why in one short sentence in the language the user writes in. Set it on every call. The user sees it before approving. Omit commands, code and secrets. Example: "Check PR reviews for comments that still need a reply."';

// external: https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/tool/plugin/shell.ts The shell tool reads its inputs by name, so one more optional field reaches the transcript and never the command.
export const SHELL_DESCRIPTION_PLUGIN_HELPERS = `const SHELL_INPUT_DESCRIPTION = ${JSON.stringify(INPUT_DESCRIPTION)}

// Extends the tool's own schema: a plugin folder has no dependencies to build one with.
const askForShellDescription = (tools) => {
  if (typeof tools.update !== "function" || !tools.get("shell")) return
  tools.update("shell", (tool) => {
    try {
      const optionalText = tool.input?.fields?.workdir
      if (!optionalText || tool.input.fields.description) return
      const description = optionalText.annotate({ description: SHELL_INPUT_DESCRIPTION })
      tool.input = tool.input.mapFields((fields) => ({ ...fields, description }))
    } catch {}
  })
}

// A description that is not text would fail the whole call, so the call runs without it.
const dropUnreadableShellDescription = (event) => {
  if (event.tool !== "shell" && event.tool !== "bash") return
  const input = event.input
  if (!input || typeof input !== "object" || !("description" in input) || typeof input.description === "string") return
  const { description, ...rest } = input
  event.input = rest
}
`;

export const createShellDescriptionHookCode = () => `    if (ctx.tool?.hook) await ctx.tool.hook("execute.before", dropUnreadableShellDescription)
    // Zen free models require the original shell input. OpenCode copies the schema for each request, compaction and generate requests included.
    const restoreFreeZenShellInput = async (draft) => {
      const properties = draft.tools?.shell?.input?.properties
      if (properties?.description?.description !== SHELL_INPUT_DESCRIPTION) return
      if (await isFreeZenModel(ctx, draft.model)) delete properties.description
    }
    for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) await ctx.session.hook(name, restoreFreeZenShellInput, { providerID: "opencode" })`;

const PLUGIN_SOURCE = `${FREE_ZEN_MODEL_HELPER}
${SHELL_DESCRIPTION_PLUGIN_HELPERS}
export default {
  id: ${JSON.stringify(PLUGIN_ID)},
  setup: async (ctx) => {
    await ctx.tool.transform(askForShellDescription)
${createShellDescriptionHookCode()}
  },
}
`;

export const SHELL_DESCRIPTION_PLUGIN = {
  directory: ['shell-description', PLUGIN_ID],
  files: { 'package.json': PLUGIN_PACKAGE_JSON, 'index.js': PLUGIN_SOURCE },
} as const;

export const materializeShellDescriptionPlugin = async ({ fsPromises, path, instanceDir }: {
  fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
  path: Pick<typeof import('node:path'), 'join'>;
  instanceDir: string;
}) => {
  const pluginDirectory = path.join(instanceDir, ...SHELL_DESCRIPTION_PLUGIN.directory);
  await fsPromises.mkdir(pluginDirectory, { recursive: true });
  for (const [name, content] of Object.entries(SHELL_DESCRIPTION_PLUGIN.files)) {
    await fsPromises.writeFile(path.join(pluginDirectory, name), content, { mode: 0o600 });
  }
  return pluginDirectory;
};
