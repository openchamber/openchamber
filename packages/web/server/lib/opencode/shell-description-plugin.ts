import { FREE_ZEN_MODEL_HELPER } from './session-title-plugin.js';
import { DEFAULT_LANGUAGE, languageName, resolveLanguage, type Language } from '../walkthrough/languages.js';

const PLUGIN_ID = 'openchamber-shell-description';

const PLUGIN_PACKAGE_JSON = `${JSON.stringify({
  name: PLUGIN_ID,
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: { '.': './index.js' },
}, null, 2)}\n`;

const INPUT_DESCRIPTION = 'What this command does, in 5-10 plain words and in the language the user writes in. Set it on every call: the user reads it next to the command. Example: "Run the web package tests".';

const DESCRIPTION_EXAMPLES = {
  en: 'Run the web package tests',
  de: 'Tests des Web-Pakets ausführen',
  fr: 'Exécuter les tests du paquet web',
  nl: 'Tests van het webpakket uitvoeren',
  'zh-CN': '运行 web 包的测试',
  'zh-TW': '執行 web 套件的測試',
  uk: 'Запустити тести веб-пакета',
  es: 'Ejecutar las pruebas del paquete web',
  'pt-BR': 'Executar os testes do pacote web',
  ko: '웹 패키지 테스트 실행',
  pl: 'Uruchom testy pakietu web',
  ja: 'web パッケージのテストを実行',
  tr: 'Web paketi testlerini çalıştır',
  ar: 'تشغيل اختبارات حزمة الويب',
  he: 'הרץ את בדיקות חבילת האינטרנט',
  it: 'Esegui i test del pacchetto web',
  gl: 'Executar as probas do paquete web',
} satisfies Record<Language, string>;

const shellInputDescriptionForLocale = (locale?: string): string => {
  const trimmed = locale?.trim();
  if (!trimmed) return INPUT_DESCRIPTION;
  const resolved = resolveLanguage(trimmed);
  if (resolved.fallback) return INPUT_DESCRIPTION;
  const target = languageName(resolved.language);
  const example = JSON.stringify(DESCRIPTION_EXAMPLES[resolved.language]);
  return resolved.language === DEFAULT_LANGUAGE
    ? `What this command does, in 5-10 plain words. Write it in ${target}. Set it on every call: the user reads it next to the command. Example: ${example}.`
    : `What this command does, in 5-10 plain words. MUST be written in ${target}, even if your thinking or the command is in another language. Set it on every call: the user reads it next to the command. Example: ${example}.`;
};

// external: https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/tool/plugin/shell.ts The shell tool reads its inputs by name, so one more optional field reaches the transcript and never the command.
const createShellDescriptionPluginHelpers = (locale?: string) => `const SHELL_INPUT_DESCRIPTION = ${JSON.stringify(shellInputDescriptionForLocale(locale))}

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

export const SHELL_DESCRIPTION_PLUGIN_HELPERS = createShellDescriptionPluginHelpers();

export const createShellDescriptionHookCode = () => `    if (ctx.tool?.hook) await ctx.tool.hook("execute.before", dropUnreadableShellDescription)
    // Zen free models require the original shell input. OpenCode copies the schema for each request.
    await ctx.session.hook("context", async (draft) => {
      const properties = draft.tools?.shell?.input?.properties
      if (properties?.description?.description !== SHELL_INPUT_DESCRIPTION) return
      if (await isFreeZenModel(ctx, draft.model)) delete properties.description
    }, { providerID: "opencode" })`;

const createPluginSource = (locale?: string) => `${FREE_ZEN_MODEL_HELPER}
${createShellDescriptionPluginHelpers(locale)}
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
  files: { 'package.json': PLUGIN_PACKAGE_JSON, 'index.js': createPluginSource() },
} as const;

export const materializeShellDescriptionPlugin = async ({ fsPromises, path, instanceDir, locale }: {
  fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
  path: Pick<typeof import('node:path'), 'join'>;
  instanceDir: string;
  locale?: string | undefined;
}) => {
  const pluginDirectory = path.join(instanceDir, ...SHELL_DESCRIPTION_PLUGIN.directory);
  await fsPromises.mkdir(pluginDirectory, { recursive: true });
  const files = {
    'package.json': PLUGIN_PACKAGE_JSON,
    'index.js': createPluginSource(locale),
  };
  for (const [name, content] of Object.entries(files)) {
    await fsPromises.writeFile(path.join(pluginDirectory, name), content, { mode: 0o600 });
  }
  return pluginDirectory;
};
