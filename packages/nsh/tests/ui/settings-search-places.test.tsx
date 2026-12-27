import { open, test } from "nsh/test";

const places = [
  ["chat-settings", "chat.reasoning"],
  ["app-link-security-settings", "general.app-links"],
  ["open-code-cli-settings", "sessions.opencode-restart"],
  ["skills-catalog-page", "skills.catalog.search,skills.catalog.add-catalog"],
  ["tunnel-settings", "tunnel.managed-remote,tunnel.managed-local-config"],
  ["extensions-page", "extensions.add,extensions.browse,extensions.updates.check"],
  ["integrations-page", "integrations.browse"],
  ["magic-prompts-page", "magic-prompts.reset-overrides"],
] as const;

for (const [unit, items] of places) {
  test(`the settings search finds ${items.replaceAll(",", ", ")} on its page`, async () => {
    const app = await open("./settings-search-places-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { unit, items } } });
    await app.waitUntil(async () => {
      await app.press("id:find");
      return app.texts().includes(`found:${items}`);
    });
  });
}
