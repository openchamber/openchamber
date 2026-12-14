const scope = "?retention-fixture";
const fixture = "/fixtures/session-retention-settings-store.ts";

const component = "@/components/sections/openchamber/SessionRetentionSettings";
const modules = {
  "/session-retention-settings.tsx": {
    [component]: component + ".tsx" + scope,
  },
  "/SessionRetentionSettings.tsx": {
    "@/stores/useUIStore": fixture,
    "@/hooks/useSessionAutoCleanup": "@/hooks/useSessionAutoCleanup.ts" + scope,
    "@/components/ui/number-input": "@/components/ui/number-input.tsx" + scope,
  },
  "/useSessionAutoCleanup.ts": {
    "@/stores/useUIStore": fixture,
    "@/stores/useGlobalSessionsStore": fixture,
  },
  "/number-input.tsx": {
    "@/lib/device": fixture,
  },
};

export function sessionRetentionSettingsFixturePlugin() {
  return {
    name: "session-retention-settings-fixture-stores",
    enforce: "pre",
    transform(source, id) {
      const scoped = id.endsWith(scope);
      if (!scoped && !id.endsWith("/fixtures/session-retention-settings.tsx")) return;
      const file = scoped ? id.slice(0, -scope.length) : id;
      const entry = Object.entries(modules).find(([suffix]) => file.endsWith(suffix));
      if (!entry) return;
      let code = source;
      for (const [from, to] of Object.entries(entry[1])) {
        code = code.replaceAll(`'${from}'`, `'${to}'`).replaceAll(`"${from}"`, `"${to}"`);
      }
      if (file.endsWith("/useSessionAutoCleanup.ts")) {
        code = `import { useCleanupRunner, useSessionRetentionRunStore } from "${fixture}";\n${code}`
          .replace("  useSessionRetentionRunStore,\n", "")
          .replace("  const currentSessionId =", "  const runCleanup = useCleanupRunner();\n  const currentSessionId =")
          .replace("runCleanup: runSessionRetentionCleanup,", "runCleanup,");
      }
      return code;
    },
  };
}
